import bcrypt from 'bcryptjs';
import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = express.Router();
router.use(authenticate);

router.get('/roles', requireRoles(ROLES.SYSTEM_ADMIN), async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM roles ORDER BY role_code ASC');
    res.json({ roles: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/users', requireRoles(ROLES.SYSTEM_ADMIN), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.user_id, u.username, u.email, u.full_name, u.role_code, u.is_active, u.created_at,
              r.display_name AS role_name,
              s.specialist_id, s.specialty_id, s.license_number, s.professional_title,
              sp.name AS specialty_name
       FROM users u
       JOIN roles r ON r.role_code = u.role_code
       LEFT JOIN specialists s ON s.user_id = u.user_id
       LEFT JOIN specialties sp ON sp.specialty_id = s.specialty_id
       ORDER BY u.user_id ASC`
    );
    res.json({ users: rows });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  username: z.string().trim().min(3).max(64),
  email: z.string().trim().email().max(255),
  fullName: z.string().trim().min(2).max(150),
  password: z.string().min(8),
  roleCode: z.enum([
    'ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST',
    'OTHER_SPECIALIST', 'FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN',
  ]),
  specialtyId: z.number().int().positive().optional().nullable(),
  licenseNumber: z.string().trim().max(64).optional().nullable(),
  professionalTitle: z.string().trim().max(100).optional().nullable(),
});

router.post('/users', requireRoles(ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const input = createUserSchema.parse(req.body);
    const isSpec = ['DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST'].includes(input.roleCode);
    if (isSpec && !input.specialtyId) {
      throw badRequest('specialtyId is required when creating a specialist user');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const created = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO users (username, email, full_name, password_hash, role_code)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING user_id, username, email, full_name, role_code, is_active, created_at`,
        [input.username, input.email, input.fullName, passwordHash, input.roleCode]
      );
      const user = rows[0];

      if (isSpec) {
        await client.query(
          `INSERT INTO specialists (user_id, specialty_id, license_number, professional_title)
           VALUES ($1, $2, $3, $4)`,
          [user.user_id, input.specialtyId, input.licenseNumber || null, input.professionalTitle || null]
        );
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'USER',
        entityId: user.user_id,
        action: 'CREATE',
        newValue: { username: user.username, role_code: user.role_code },
        ipAddress: req.ip,
      });

      return user;
    });

    res.status(201).json({ user: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id', requireRoles(ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const targetUserId = Number(req.params.id);
    const { isActive, roleCode, fullName } = req.body || {};

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query(
        'SELECT user_id, username, email, full_name, role_code, is_active, token_version FROM users WHERE user_id = $1 FOR UPDATE',
        [targetUserId]
      );
      if (prevRes.rows.length === 0) throw notFound('User not found');
      const prev = prevRes.rows[0];

      const nextActive = isActive !== undefined ? Boolean(isActive) : prev.is_active;
      const bumpTokenVersion = nextActive === false || (roleCode && roleCode !== prev.role_code);

      const { rows } = await client.query(
        `UPDATE users
         SET is_active = $2,
             role_code = COALESCE($3, role_code),
             full_name = COALESCE($4, full_name),
             token_version = token_version + $5
         WHERE user_id = $1
         RETURNING user_id, username, email, full_name, role_code, is_active`,
        [targetUserId, nextActive, roleCode || null, fullName || null, bumpTokenVersion ? 1 : 0]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'USER',
        entityId: targetUserId,
        action: 'UPDATE',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/settings', requireRoles(ROLES.SYSTEM_ADMIN, ROLES.ADMIN_RECEPTIONIST, ROLES.FINANCE_ACCOUNTANT), async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM system_settings ORDER BY setting_key ASC');
    res.json({ settings: rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/settings/:key', requireRoles(ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const key = req.params.key;
    const { settingValue } = req.body || {};
    if (settingValue === undefined) {
      throw badRequest('settingValue is required');
    }

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query('SELECT * FROM system_settings WHERE setting_key = $1', [key]);
      if (prevRes.rows.length === 0) throw notFound('System setting not found');

      const { rows } = await client.query(
        `UPDATE system_settings
         SET setting_value = $2::jsonb, updated_by_user_id = $3, updated_at = now()
         WHERE setting_key = $1
         RETURNING *`,
        [key, JSON.stringify(settingValue), req.user.userId]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'SYSTEM_SETTING',
        entityId: key,
        action: 'UPDATE',
        previousValue: prevRes.rows[0].setting_value,
        newValue: rows[0].setting_value,
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ setting: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', requireRoles(ROLES.SYSTEM_ADMIN, ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];

    if (req.user.roleCode === ROLES.FINANCE_ACCOUNTANT) {
      conditions.push(`al.entity_type IN ('BUDGET', 'INVOICE', 'FINANCIAL_TRANSACTION', 'CASE_AUDIT', 'SPECIALIST_PAYMENT', 'PAYMENT_RULE', 'TREATMENT_PLAN', 'CASE_ACTUAL_COST')`);
    }
    if (req.query.entityType) {
      params.push(String(req.query.entityType));
      conditions.push(`al.entity_type = $${params.length}`);
    }
    if (req.query.action) {
      params.push(String(req.query.action));
      conditions.push(`al.action = $${params.length}`);
    }

    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 100)));
    params.push(limit);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT al.*, u.username AS actor_username, u.full_name AS actor_name, u.role_code AS actor_role
       FROM audit_logs al
       LEFT JOIN users u ON u.user_id = al.actor_user_id
       ${where}
       ORDER BY al.occurred_at DESC, al.audit_log_id DESC
       LIMIT $${params.length}`,
      params
    );

    res.json({ auditLogs: rows });
  } catch (err) {
    next(err);
  }
});

export default router;
