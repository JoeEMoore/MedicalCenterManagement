import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { notFound } from '../utils/errors.js';

const router = express.Router();

router.use(authenticate);

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT specialty_id, code, name, department_name, case_code_prefix,
              description, clinical_template_schema, is_active, created_at
       FROM specialties
       ORDER BY specialty_id ASC`
    );
    res.json({ specialties: rows });
  } catch (err) {
    next(err);
  }
});

const createSpecialtySchema = z.object({
  code: z.string().trim().min(2).max(32).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(100),
  departmentName: z.string().trim().min(2).max(100),
  caseCodePrefix: z.string().trim().min(2).max(10).regex(/^[A-Z0-9]+$/),
  description: z.string().trim().optional().nullable(),
  clinicalTemplateSchema: z.record(z.any()).default({ type: 'object', properties: {} }),
});

router.post('/', requireRoles(ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const input = createSpecialtySchema.parse(req.body);
    const created = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO specialties (
           code, name, department_name, case_code_prefix, description, clinical_template_schema
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)
         RETURNING *`,
        [
          input.code,
          input.name,
          input.departmentName,
          input.caseCodePrefix,
          input.description || null,
          JSON.stringify(input.clinicalTemplateSchema),
        ]
      );
      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'SPECIALTY',
        entityId: rows[0].specialty_id,
        action: 'CREATE',
        newValue: rows[0],
        ipAddress: req.ip,
      });
      return rows[0];
    });
    res.status(201).json({ specialty: created });
  } catch (err) {
    next(err);
  }
});

const updateSpecialtySchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  departmentName: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().optional().nullable(),
  clinicalTemplateSchema: z.record(z.any()).optional(),
  isActive: z.boolean().optional(),
});

router.patch('/:id', requireRoles(ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const specialtyId = Number(req.params.id);
    const input = updateSpecialtySchema.parse(req.body);
    const updated = await withTransaction(async (client) => {
      const prev = await client.query('SELECT * FROM specialties WHERE specialty_id = $1', [specialtyId]);
      if (prev.rows.length === 0) {
        throw notFound('Specialty not found');
      }
      const p = prev.rows[0];
      const { rows } = await client.query(
        `UPDATE specialties
         SET name = $2,
             department_name = $3,
             description = $4,
             clinical_template_schema = $5::jsonb,
             is_active = $6
         WHERE specialty_id = $1
         RETURNING *`,
        [
          specialtyId,
          input.name ?? p.name,
          input.departmentName ?? p.department_name,
          input.description !== undefined ? input.description : p.description,
          JSON.stringify(input.clinicalTemplateSchema ?? p.clinical_template_schema),
          input.isActive ?? p.is_active,
        ]
      );
      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'SPECIALTY',
        entityId: specialtyId,
        action: 'UPDATE',
        previousValue: p,
        newValue: rows[0],
        ipAddress: req.ip,
      });
      return rows[0];
    });
    res.json({ specialty: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/directory/specialists', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.specialist_id, s.user_id, s.specialty_id, s.license_number, s.professional_title, s.is_active,
              u.full_name, u.email, u.username, u.role_code,
              sp.code AS specialty_code, sp.name AS specialty_name, sp.department_name
       FROM specialists s
       JOIN users u ON u.user_id = s.user_id
       JOIN specialties sp ON sp.specialty_id = s.specialty_id
       ORDER BY u.full_name ASC`
    );
    res.json({ specialists: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/directory/rooms', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.room_id, r.room_code, r.name, r.specialty_id, r.is_active,
              sp.name AS specialty_name
       FROM rooms r
       LEFT JOIN specialties sp ON sp.specialty_id = r.specialty_id
       ORDER BY r.room_code ASC`
    );
    res.json({ rooms: rows });
  } catch (err) {
    next(err);
  }
});

export default router;
