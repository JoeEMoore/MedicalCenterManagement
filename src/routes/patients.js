import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, isSpecialistRole, logAccessDenied, requireRoles } from '../middleware/rbac.js';
import {
  acquirePatientLock,
  assertValidActiveLock,
  createLockRequest,
  getPatientActiveLockStatus,
  overridePatientLock,
  releasePatientLock,
  renewPatientLock,
} from '../services/lockService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';

const router = express.Router();
router.use(authenticate);

function extractLockToken(req) {
  return req.headers['x-lock-token'] || req.body?.lock_token || req.body?.lockToken || null;
}

// Search / List patients
router.get('/', async (req, res, next) => {
  try {
    const q = (req.query.q || '').toString().trim();
    const specialtyId = req.query.specialtyId ? Number(req.query.specialtyId) : null;
    const caseStatus = req.query.caseStatus ? req.query.caseStatus.toString().trim() : null;

    const conditions = [];
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      conditions.push(`(
        p.patient_code ILIKE $${idx}
        OR p.first_name ILIKE $${idx}
        OR p.last_name ILIKE $${idx}
        OR (p.first_name || ' ' || p.last_name) ILIKE $${idx}
        OR COALESCE(p.phone, '') ILIKE $${idx}
        OR COALESCE(p.email, '') ILIKE $${idx}
      )`);
    }

    if (specialtyId) {
      params.push(specialtyId);
      conditions.push(`EXISTS (
        SELECT 1 FROM clinical_cases cc
        WHERE cc.patient_id = p.patient_id AND cc.specialty_id = $${params.length}
      )`);
    }

    if (caseStatus) {
      params.push(caseStatus);
      conditions.push(`EXISTS (
        SELECT 1 FROM clinical_cases cc
        WHERE cc.patient_id = p.patient_id AND cc.status = $${params.length}
      )`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const isFinance = req.user.roleCode === ROLES.FINANCE_ACCOUNTANT;

    const { rows } = await pool.query(
      `SELECT p.patient_id, p.patient_code, p.first_name, p.last_name, p.date_of_birth,
              p.phone, p.email, p.address, p.registration_date, p.version,
              ${isFinance ? 'NULL::text AS general_medical_notes,' : 'p.general_medical_notes,'}
              rl.lock_id AS active_lock_id,
              rl.locked_by_user_id,
              lu.full_name AS locked_by_name,
              rl.expires_at AS lock_expires_at,
              COALESCE(vfs.outstanding_balance, 0.00) AS outstanding_balance,
              COALESCE(vfs.remaining_budget, 0.00) AS remaining_budget,
              (SELECT COUNT(*) FROM clinical_cases cc WHERE cc.patient_id = p.patient_id AND cc.status IN ('OPEN', 'IN_PROGRESS', 'SUBMITTED_FOR_AUDIT'))::int AS active_case_count
       FROM patients p
       LEFT JOIN record_locks rl ON rl.patient_id = p.patient_id AND rl.status = 'ACTIVE' AND rl.expires_at > now()
       LEFT JOIN users lu ON lu.user_id = rl.locked_by_user_id
       LEFT JOIN v_patient_financial_summary vfs ON vfs.patient_id = p.patient_id
       ${whereClause}
       ORDER BY p.patient_code ASC`,
      params
    );

    res.json({ patients: rows });
  } catch (err) {
    next(err);
  }
});

const createPatientSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable().or(z.literal('')),
  address: z.string().trim().optional().nullable(),
  emergencyContactName: z.string().trim().max(150).optional().nullable(),
  emergencyContactPhone: z.string().trim().max(40).optional().nullable(),
  generalMedicalNotes: z.string().trim().optional().nullable(),
  initialBudgetAmount: z.number().nonnegative().optional().nullable(),
  confirmDuplicate: z.boolean().optional(),
});

router.post('/', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const input = createPatientSchema.parse(req.body);
    if (new Date(input.dateOfBirth) > new Date()) {
      throw badRequest('Date of birth cannot be in the future');
    }

    const emailNormalized = input.email && input.email !== '' ? input.email : null;

    if (!input.confirmDuplicate) {
      const dup = await pool.query(
        `SELECT patient_id, patient_code, first_name, last_name, date_of_birth, email
         FROM patients
         WHERE (LOWER(first_name) = LOWER($1) AND LOWER(last_name) = LOWER($2) AND date_of_birth = $3)
            OR ($4::text IS NOT NULL AND LOWER(email) = LOWER($4))`,
        [input.firstName, input.lastName, input.dateOfBirth, emailNormalized]
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({
          error: {
            code: 'POTENTIAL_DUPLICATE_PATIENT',
            message: 'A patient with matching name/date of birth or email already exists. Confirm duplicate creation if intentional.',
            details: { matches: dup.rows },
          },
        });
      }
    }

    const result = await withTransaction(async (client) => {
      const seqRes = await client.query("SELECT nextval('seq_patient_code') AS seq");
      const patientCode = `PAT-${String(seqRes.rows[0].seq).padStart(4, '0')}`;

      const { rows } = await client.query(
        `INSERT INTO patients (
           patient_code, first_name, last_name, date_of_birth, phone, email, address,
           emergency_contact_name, emergency_contact_phone, general_medical_notes, created_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          patientCode,
          input.firstName,
          input.lastName,
          input.dateOfBirth,
          input.phone || null,
          emailNormalized,
          input.address || null,
          input.emergencyContactName || null,
          input.emergencyContactPhone || null,
          input.generalMedicalNotes || null,
          req.user.userId,
        ]
      );
      const patient = rows[0];

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'PATIENT',
        entityId: patient.patient_code,
        action: 'CREATE',
        newValue: patient,
        ipAddress: req.ip,
      });

      if (input.initialBudgetAmount && input.initialBudgetAmount > 0) {
        await client.query(
          `INSERT INTO budgets (
             patient_id, case_id, scope, allocated_amount, approved_amount,
             approval_status, notes, created_by_user_id
           ) VALUES ($1, NULL, 'PATIENT', $2, $2, 'PENDING', 'Initial proposed patient budget at registration', $3)`,
          [patient.patient_id, input.initialBudgetAmount, req.user.userId]
        );
      }

      return patient;
    });

    res.status(201).json({ patient: result });
  } catch (err) {
    next(err);
  }
});

// Consolidated patient detail (always allowed read-only even when locked)
router.get('/:id', async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    if (!Number.isInteger(patientId)) {
      throw badRequest('Invalid patient id');
    }

    const patRes = await pool.query('SELECT * FROM patients WHERE patient_id = $1', [patientId]);
    if (patRes.rows.length === 0) {
      throw notFound('Patient not found');
    }
    const rawPatient = patRes.rows[0];
    const role = req.user.roleCode;

    // Role-based projection on patient fields
    const patient = role === ROLES.FINANCE_ACCOUNTANT
      ? {
          patient_id: rawPatient.patient_id,
          patient_code: rawPatient.patient_code,
          first_name: rawPatient.first_name,
          last_name: rawPatient.last_name,
          date_of_birth: rawPatient.date_of_birth,
          phone: rawPatient.phone,
          email: rawPatient.email,
          registration_date: rawPatient.registration_date,
          version: rawPatient.version,
        }
      : rawPatient;

    const lockStatus = await getPatientActiveLockStatus(patientId);

    const lockReqRes = await pool.query(
      `SELECT r.request_id, r.requested_by_user_id, r.requested_at, r.status, r.note,
              u.full_name AS requested_by_name, u.role_code AS requested_by_role
       FROM record_lock_requests r
       JOIN users u ON u.user_id = r.requested_by_user_id
       WHERE r.patient_id = $1 AND r.status = 'WAITING'
       ORDER BY r.requested_at ASC`,
      [patientId]
    );

    const aptRes = await pool.query(
      `SELECT a.appointment_id, a.appointment_code, a.patient_id, a.specialist_id, a.specialty_id,
              a.case_id, a.room_id, a.scheduled_start, a.duration_minutes, a.scheduled_end,
              a.appointment_type, a.status, a.notes,
              u.full_name AS specialist_name, sp.name AS specialty_name, r.name AS room_name,
              COALESCE((
                SELECT json_agg(json_build_object(
                  'reminder_id', rem.reminder_id,
                  'channel', rem.channel,
                  'lead_time_minutes', rem.lead_time_minutes,
                  'scheduled_send_at', rem.scheduled_send_at,
                  'delivery_status', rem.delivery_status,
                  'sent_at', rem.sent_at
                ) ORDER BY rem.scheduled_send_at)
                FROM appointment_reminders rem WHERE rem.appointment_id = a.appointment_id
              ), '[]'::json) AS reminders
       FROM appointments a
       JOIN specialists s ON s.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = s.user_id
       JOIN specialties sp ON sp.specialty_id = a.specialty_id
       LEFT JOIN rooms r ON r.room_id = a.room_id
       WHERE a.patient_id = $1
       ORDER BY a.scheduled_start DESC`,
      [patientId]
    );

    const caseRes = await pool.query(
      `SELECT c.case_id, c.case_code, c.patient_id, c.specialty_id, c.responsible_specialist_id,
              c.primary_diagnosis, c.status, c.opened_date, c.completed_date, c.version,
              sp.code AS specialty_code, sp.name AS specialty_name,
              u.full_name AS specialist_name,
              vfs.estimated_cost, vfs.actual_cost, vfs.cost_variance, vfs.approved_case_budget, vfs.total_invoiced
       FROM clinical_cases c
       JOIN specialties sp ON sp.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = s.user_id
       LEFT JOIN v_case_financial_summary vfs ON vfs.case_id = c.case_id
       WHERE c.patient_id = $1
       ORDER BY c.opened_date DESC, c.case_id DESC`,
      [patientId]
    );

    // Project cases according to RBAC privacy boundaries
    const cases = caseRes.rows.map((c) => {
      const isOwnSpecialtySpecialist =
        isSpecialistRole(role) && Number(c.specialty_id) === Number(req.user.specialtyId);
      const canSeeDiagnosis = isOwnSpecialtySpecialist;
      return {
        case_id: Number(c.case_id),
        case_code: c.case_code,
        patient_id: Number(c.patient_id),
        specialty_id: Number(c.specialty_id),
        specialty_code: c.specialty_code,
        specialty_name: c.specialty_name,
        responsible_specialist_id: Number(c.responsible_specialist_id),
        specialist_name: c.specialist_name,
        status: c.status,
        opened_date: c.opened_date,
        completed_date: c.completed_date,
        version: c.version,
        primary_diagnosis: canSeeDiagnosis ? c.primary_diagnosis : null,
        clinical_access: isOwnSpecialtySpecialist ? 'FULL_OWN_SPECIALTY' : 'METADATA_ONLY',
        financials: {
          estimated_cost: Number(c.estimated_cost || 0),
          actual_cost: Number(c.actual_cost || 0),
          cost_variance: Number(c.cost_variance || 0),
          approved_case_budget: Number(c.approved_case_budget || 0),
          total_invoiced: Number(c.total_invoiced || 0),
        },
      };
    });

    const finRes = await pool.query(
      'SELECT * FROM v_patient_financial_summary WHERE patient_id = $1',
      [patientId]
    );

    const budgetRes = await pool.query(
      `SELECT b.*, u.full_name AS approved_by_name
       FROM budgets b
       LEFT JOIN users u ON u.user_id = b.approved_by_user_id
       WHERE b.patient_id = $1
       ORDER BY b.scope DESC, b.created_at DESC`,
      [patientId]
    );

    res.json({
      patient,
      lockStatus: {
        ...lockStatus,
        waitingRequests: lockReqRes.rows,
      },
      appointments: aptRes.rows,
      cases,
      financialSummary: finRes.rows[0] || null,
      budgets: budgetRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

const updatePatientSchema = z.object({
  version: z.number().int().min(1),
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable().or(z.literal('')),
  address: z.string().trim().optional().nullable(),
  emergencyContactName: z.string().trim().max(150).optional().nullable(),
  emergencyContactPhone: z.string().trim().max(40).optional().nullable(),
  generalMedicalNotes: z.string().trim().optional().nullable(),
});

router.patch('/:id', async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const role = req.user.roleCode;

    if (role === ROLES.FINANCE_ACCOUNTANT) {
      await logAccessDenied(req, 'PATIENT', patientId, 'Finance role cannot modify patient records');
      throw forbidden('Finance/Accountant role does not have edit access to patient records.');
    }

    const input = updatePatientSchema.parse(req.body);
    const lockToken = extractLockToken(req);

    // Specialists may only update general_medical_notes
    if (isSpecialistRole(role)) {
      const demographicFields = [
        'firstName', 'lastName', 'dateOfBirth', 'phone', 'email', 'address',
        'emergencyContactName', 'emergencyContactPhone',
      ];
      const touched = demographicFields.filter((f) => input[f] !== undefined);
      if (touched.length > 0) {
        await logAccessDenied(req, 'PATIENT', patientId, `Specialist attempted to modify demographics: ${touched.join(', ')}`);
        throw forbidden('Specialists may only update general medical notes; demographic changes require Receptionist/Admin.');
      }
    }

    const updated = await withTransaction(async (client) => {
      await assertValidActiveLock(client, {
        patientId,
        userId: req.user.userId,
        lockToken,
      });

      const prevRes = await client.query('SELECT * FROM patients WHERE patient_id = $1 FOR UPDATE', [patientId]);
      if (prevRes.rows.length === 0) {
        throw notFound('Patient not found');
      }
      const prev = prevRes.rows[0];

      if (Number(prev.version) !== input.version) {
        throw conflict(
          `Optimistic concurrency conflict: patient version is ${prev.version}, but request sent ${input.version}. Reload the record and retry.`,
          { currentVersion: prev.version, sentVersion: input.version },
          'VERSION_CONFLICT'
        );
      }

      const emailNorm = input.email === '' ? null : (input.email !== undefined ? input.email : prev.email);
      const { rows } = await client.query(
        `UPDATE patients
         SET first_name = $2,
             last_name = $3,
             date_of_birth = $4,
             phone = $5,
             email = $6,
             address = $7,
             emergency_contact_name = $8,
             emergency_contact_phone = $9,
             general_medical_notes = $10,
             version = version + 1
         WHERE patient_id = $1 AND version = $11
         RETURNING *`,
        [
          patientId,
          input.firstName ?? prev.first_name,
          input.lastName ?? prev.last_name,
          input.dateOfBirth ?? prev.date_of_birth,
          input.phone !== undefined ? input.phone : prev.phone,
          emailNorm,
          input.address !== undefined ? input.address : prev.address,
          input.emergencyContactName !== undefined ? input.emergencyContactName : prev.emergency_contact_name,
          input.emergencyContactPhone !== undefined ? input.emergencyContactPhone : prev.emergency_contact_phone,
          input.generalMedicalNotes !== undefined ? input.generalMedicalNotes : prev.general_medical_notes,
          input.version,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'PATIENT',
        entityId: prev.patient_code,
        action: 'UPDATE',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ patient: updated });
  } catch (err) {
    next(err);
  }
});

// Record lock endpoints
router.get('/:id/lock', async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const status = await getPatientActiveLockStatus(patientId);
    res.json(status);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/lock/acquire', async (req, res, next) => {
  try {
    if (req.user.roleCode === ROLES.FINANCE_ACCOUNTANT) {
      await logAccessDenied(req, 'RECORD_LOCK', req.params.id, 'Finance role cannot acquire patient edit lock');
      throw forbidden('Finance/Accountant role has read-only access and cannot acquire patient edit locks.');
    }
    const patientId = Number(req.params.id);
    const leaseMinutesOverride = req.body?.leaseMinutes ? Number(req.body.leaseMinutes) : null;
    const result = await acquirePatientLock({
      patientId,
      userId: req.user.userId,
      leaseMinutesOverride,
      ipAddress: req.ip,
    });
    res.status(200).json({
      lock: result.lock,
      renewed: result.renewed,
      message: result.renewed ? 'Edit lock lease renewed' : 'Edit lock acquired',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/lock/renew', async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const lockToken = extractLockToken(req);
    const leaseMinutesOverride = req.body?.leaseMinutes ? Number(req.body.leaseMinutes) : null;
    const lock = await renewPatientLock({
      patientId,
      userId: req.user.userId,
      lockToken,
      leaseMinutesOverride,
      ipAddress: req.ip,
    });
    res.json({ lock, message: 'Lock lease renewed' });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/lock/release', async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const lockToken = extractLockToken(req);
    const lock = await releasePatientLock({
      patientId,
      userId: req.user.userId,
      lockToken,
      ipAddress: req.ip,
    });
    res.json({ lock, message: 'Edit lock released' });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/lock/request', async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const note = req.body?.note ? String(req.body.note).trim() : null;
    const request = await createLockRequest({
      patientId,
      userId: req.user.userId,
      note,
    });
    res.status(201).json({ lockRequest: request });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/lock/override', requireRoles(ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const reason = req.body?.reason ? String(req.body.reason) : '';
    const overridden = await overridePatientLock({
      patientId,
      adminUserId: req.user.userId,
      reason,
      ipAddress: req.ip,
    });
    res.json({ lock: overridden, message: 'Active lock overridden by System Administrator' });
  } catch (err) {
    next(err);
  }
});

export default router;
