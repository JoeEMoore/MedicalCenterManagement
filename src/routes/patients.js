import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles, specialtyRoleForCode } from '../middleware/rbac.js';
import { acquireLock, getActiveLock, releaseLock, requireLockToken } from '../services/lockService.js';
import { getPatientFinancialSummary } from '../services/financeService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const q = (req.query.q || '').trim();
    const { rows } = await pool.query(
      `SELECT patient_id, patient_code, full_name, date_of_birth, phone, email
       FROM patients
       WHERE ($1 = '' OR patient_code ILIKE '%' || $1 || '%'
              OR full_name ILIKE '%' || $1 || '%'
              OR email ILIKE '%' || $1 || '%')
       ORDER BY patient_code`,
      [q]
    );
    res.json({ patients: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { fullName, dateOfBirth, phone, email, address, emergencyContact, medicalNotes } = req.body || {};
    if (!fullName || !dateOfBirth) throw badRequest('fullName and dateOfBirth are required');

    const seq = await pool.query(`SELECT nextval('seq_patient_code') AS n`);
    const patientCode = `PAT-${String(seq.rows[0].n).padStart(4, '0')}`;

    const { rows } = await pool.query(
      `INSERT INTO patients (patient_code, full_name, date_of_birth, phone, email, address, emergency_contact, medical_notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [patientCode, fullName, dateOfBirth, phone || null, email || null, address || null, emergencyContact || null, medicalNotes || null]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'PATIENT',
      entityId: patientCode,
      action: 'CREATE',
      details: { full_name: fullName },
    });
    res.status(201).json({ patient: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/:patientId', async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const { rows } = await pool.query('SELECT * FROM patients WHERE patient_id = $1', [patientId]);
    if (rows.length === 0) throw notFound('Patient not found');

    const lock = await getActiveLock(patientId);
    const cases = await pool.query(
      `SELECT c.*, s.code AS specialty_code, s.name AS specialty_name,
              u.full_name AS specialist_name
       FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id
       JOIN specialists sp ON sp.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = sp.user_id
       WHERE c.patient_id = $1
       ORDER BY c.case_code`,
      [patientId]
    );

    // Clinical records — redact specialty_data for cross-specialty viewers
    const records = await pool.query(
      `SELECT cr.*, c.case_code, s.code AS specialty_code
       FROM clinical_records cr
       JOIN cases c ON c.case_id = cr.case_id
       JOIN specialties s ON s.specialty_id = c.specialty_id
       WHERE c.patient_id = $1
       ORDER BY cr.visit_date DESC`,
      [patientId]
    );

    const clinical = [];
    for (const rec of records.rows) {
      const canSee = req.user.role === 'SYSTEM_ADMIN'
        || req.user.role === specialtyRoleForCode(rec.specialty_code);
      clinical.push({
        ...rec,
        specialty_data: canSee ? rec.specialty_data : null,
        clinical_redacted: !canSee,
      });
    }

    const finance = await getPatientFinancialSummary(patientId);
    const appointments = await pool.query(
      `SELECT a.*, u.full_name AS specialist_name
       FROM appointments a
       JOIN specialists sp ON sp.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       WHERE a.patient_id = $1
       ORDER BY a.scheduled_start DESC`,
      [patientId]
    );

    res.json({
      patient: rows[0],
      lock: lock
        ? {
            isLocked: true,
            lockedByName: lock.locked_by_name,
            lockedByUsername: lock.locked_by_username,
            lockedByUserId: lock.locked_by_user_id,
            expiresAt: lock.expires_at,
            lockToken: Number(lock.locked_by_user_id) === req.user.userId ? lock.lock_token : undefined,
          }
        : { isLocked: false },
      cases: cases.rows,
      clinicalRecords: clinical,
      appointments: appointments.rows,
      finance,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:patientId', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN', 'DENTIST', 'PODIATRIST'), async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const lockToken = req.headers['x-lock-token'];
    await requireLockToken(patientId, req.user.userId, lockToken);

    if (req.user.role === 'FINANCE_ACCOUNTANT') {
      throw badRequest('Finance cannot edit patient demographics');
    }

    const { fullName, phone, email, address, emergencyContact, medicalNotes } = req.body || {};
    const { rows } = await pool.query(
      `UPDATE patients SET
         full_name = COALESCE($2, full_name),
         phone = COALESCE($3, phone),
         email = COALESCE($4, email),
         address = COALESCE($5, address),
         emergency_contact = COALESCE($6, emergency_contact),
         medical_notes = COALESCE($7, medical_notes)
       WHERE patient_id = $1
       RETURNING *`,
      [patientId, fullName, phone, email, address, emergencyContact, medicalNotes]
    );
    if (rows.length === 0) throw notFound('Patient not found');
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'PATIENT',
      entityId: rows[0].patient_code,
      action: 'UPDATE',
    });
    res.json({ patient: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:patientId/lock/acquire', requireRoles('ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const result = await acquireLock({ patientId, userId: req.user.userId });
    res.json({
      lock: {
        lockId: result.lock.lock_id,
        patientId: result.lock.patient_id,
        lockToken: result.lock.lock_token,
        expiresAt: result.lock.expires_at,
        status: result.lock.status,
      },
      renewed: result.renewed,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:patientId/lock/release', requireRoles('ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const lockToken = req.headers['x-lock-token'] || req.body?.lockToken;
    const result = await releaseLock({ patientId, userId: req.user.userId, lockToken });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
