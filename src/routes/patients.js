import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles, specialtyRoleForCode } from '../middleware/rbac.js';
import {
  acquireLock, getActiveLock, releaseLock, requireLockToken, requestAccess,
} from '../services/lockService.js';
import { getCaseFinancialBreakdown, getPatientFinancialSummary } from '../services/financeService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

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
  } catch (err) { next(err); }
});

router.post('/', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { fullName, dateOfBirth, phone, email, address, emergencyContact, medicalNotes } = req.body || {};
    if (!fullName || !dateOfBirth) throw badRequest('fullName and dateOfBirth are required');
    const seq = await pool.query(`SELECT nextval('seq_patient_code') AS n`);
    const patientCode = `PAT-${String(seq.rows[0].n).padStart(4, '0')}`;
    const { rows } = await pool.query(
      `INSERT INTO patients (patient_code, full_name, date_of_birth, phone, email, address, emergency_contact, medical_notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [patientCode, fullName, dateOfBirth, phone || null, email || null, address || null, emergencyContact || null, medicalNotes || null]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'PATIENT', entityId: patientCode, action: 'CREATE',
      details: { full_name: fullName },
    });
    res.status(201).json({ patient: rows[0] });
  } catch (err) { next(err); }
});

router.get('/:patientId', async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const { rows } = await pool.query('SELECT * FROM patients WHERE patient_id = $1', [patientId]);
    if (rows.length === 0) throw notFound('Patient not found');

    const lock = await getActiveLock(patientId);
    const waiting = await pool.query(
      `SELECT r.request_id, r.note, r.requested_at, u.full_name AS requester_name
       FROM lock_access_requests r JOIN users u ON u.user_id = r.requested_by_user_id
       WHERE r.patient_id = $1 AND r.status = 'WAITING' ORDER BY r.requested_at`,
      [patientId]
    );

    const cases = await pool.query(
      `SELECT c.*, s.code AS specialty_code, s.name AS specialty_name, s.department_name,
              u.full_name AS specialist_name
       FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id
       JOIN specialists sp ON sp.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = sp.user_id
       WHERE c.patient_id = $1 ORDER BY c.case_code`,
      [patientId]
    );

    const records = await pool.query(
      `SELECT cr.*, c.case_code, s.code AS specialty_code
       FROM clinical_records cr
       JOIN cases c ON c.case_id = cr.case_id
       JOIN specialties s ON s.specialty_id = c.specialty_id
       WHERE c.patient_id = $1 ORDER BY cr.visit_date DESC`,
      [patientId]
    );
    const clinical = records.rows.map((rec) => {
      const canSee = req.user.role === 'SYSTEM_ADMIN' || req.user.role === specialtyRoleForCode(rec.specialty_code);
      return { ...rec, specialty_data: canSee ? rec.specialty_data : null, clinical_redacted: !canSee };
    });

    const attachments = await pool.query(
      `SELECT a.*, c.case_code, u.full_name AS uploader_name
       FROM attachments a
       JOIN cases c ON c.case_id = a.case_id
       LEFT JOIN users u ON u.user_id = a.uploaded_by
       WHERE a.patient_id = $1 ORDER BY a.uploaded_at DESC`,
      [patientId]
    );

    const finance = await getPatientFinancialSummary(patientId);
    const caseFinance = await getCaseFinancialBreakdown(patientId);
    const plans = await pool.query(
      `SELECT tp.*, c.case_code
       FROM treatment_plans tp
       JOIN cases c ON c.case_id = tp.case_id
       WHERE c.patient_id = $1
       ORDER BY tp.created_at DESC`,
      [patientId]
    );
    const appointments = await pool.query(
      `SELECT a.*, u.full_name AS specialist_name, s.name AS department_name
       FROM appointments a
       JOIN specialists sp ON sp.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = a.specialty_id
       WHERE a.patient_id = $1 ORDER BY a.scheduled_start DESC`,
      [patientId]
    );

    res.json({
      patient: rows[0],
      lockPolicy: {
        readOnlyWhileLocked: true,
        nextStepsWhenLocked: ['Wait for release or lease expiry', 'Request access (notifies holder via audit log)'],
      },
      lock: lock
        ? {
            isLocked: true,
            lockedByName: lock.locked_by_name,
            lockedByUsername: lock.locked_by_username,
            lockedByUserId: lock.locked_by_user_id,
            expiresAt: lock.expires_at,
            lockToken: Number(lock.locked_by_user_id) === req.user.userId ? lock.lock_token : undefined,
            waitingRequests: waiting.rows,
          }
        : { isLocked: false, waitingRequests: waiting.rows },
      cases: cases.rows,
      treatmentPlans: plans.rows,
      clinicalRecords: clinical,
      attachments: attachments.rows,
      appointments: appointments.rows,
      finance,
      caseFinance,
    });
  } catch (err) { next(err); }
});

router.put('/:patientId', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN', 'DENTIST', 'PODIATRIST'), async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    await requireLockToken(patientId, req.user.userId, req.headers['x-lock-token']);
    const { fullName, phone, email, address, emergencyContact, medicalNotes, version } = req.body || {};
    if (version == null) throw badRequest('version is required for optimistic concurrency');

    const { rows } = await pool.query(
      `UPDATE patients SET
         full_name = COALESCE($2, full_name),
         phone = COALESCE($3, phone),
         email = COALESCE($4, email),
         address = COALESCE($5, address),
         emergency_contact = COALESCE($6, emergency_contact),
         medical_notes = COALESCE($7, medical_notes),
         version = version + 1
       WHERE patient_id = $1 AND version = $8
       RETURNING *`,
      [patientId, fullName, phone, email, address, emergencyContact, medicalNotes, version]
    );
    if (rows.length === 0) throw conflict('Stale version or patient not found — reload and retry');
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'PATIENT', entityId: rows[0].patient_code, action: 'UPDATE',
    });
    res.json({ patient: rows[0] });
  } catch (err) { next(err); }
});

router.post('/:patientId/lock/acquire', requireRoles('ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const result = await acquireLock({ patientId: Number(req.params.patientId), userId: req.user.userId });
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
  } catch (err) { next(err); }
});

router.post('/:patientId/lock/release', requireRoles('ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const lockToken = req.headers['x-lock-token'] || req.body?.lockToken;
    res.json(await releaseLock({ patientId: Number(req.params.patientId), userId: req.user.userId, lockToken }));
  } catch (err) { next(err); }
});

router.post('/:patientId/lock/request', requireRoles('ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const result = await requestAccess({
      patientId: Number(req.params.patientId),
      userId: req.user.userId,
      note: req.body?.note,
    });
    res.status(201).json(result);
  } catch (err) { next(err); }
});

router.get('/:patientId/attachments/:attachmentId', async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const attachmentId = Number(req.params.attachmentId);
    const { rows } = await pool.query(
      `SELECT * FROM attachments WHERE attachment_id = $1 AND patient_id = $2`,
      [attachmentId, patientId]
    );
    if (rows.length === 0) throw notFound('Attachment not found');
    const att = rows[0];
    const filePath = path.join(config.uploadDir, att.storage_key);
    try {
      await fs.access(filePath);
    } catch {
      throw notFound('Attachment file missing on disk');
    }
    res.download(filePath, att.file_name);
  } catch (err) { next(err); }
});

router.post('/:patientId/attachments', requireRoles('DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    await requireLockToken(patientId, req.user.userId, req.headers['x-lock-token']);
    const { caseId, category, fileName, description, contentBase64 } = req.body || {};
    if (!caseId || !fileName || !contentBase64) throw badRequest('caseId, fileName, contentBase64 required');

    const c = await pool.query(
      `SELECT c.*, s.code AS specialty_code FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id
       WHERE c.case_id = $1 AND c.patient_id = $2`,
      [caseId, patientId]
    );
    if (c.rows.length === 0) throw notFound('Case not found for patient');
    if (req.user.role !== 'SYSTEM_ADMIN' && req.user.role !== specialtyRoleForCode(c.rows[0].specialty_code)) {
      throw badRequest('Cannot attach to another specialty case');
    }

    await fs.mkdir(config.uploadDir, { recursive: true });
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageKey = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`;
    await fs.writeFile(path.join(config.uploadDir, storageKey), Buffer.from(contentBase64, 'base64'));

    const { rows } = await pool.query(
      `INSERT INTO attachments (patient_id, case_id, category, file_name, description, storage_key, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [patientId, caseId, category || 'OTHER', safeName, description || null, storageKey, req.user.userId]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'ATTACHMENT', entityId: rows[0].attachment_id, action: 'CREATE',
    });
    res.status(201).json({ attachment: rows[0] });
  } catch (err) { next(err); }
});

export default router;
