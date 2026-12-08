import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles, assertSpecialtyClinicalAccess, specialtyRoleForCode } from '../middleware/rbac.js';
import { requireLockToken } from '../services/lockService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.*, s.code AS specialty_code, s.name AS specialty_name,
              p.patient_code, p.full_name AS patient_name
       FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id
       JOIN patients p ON p.patient_id = c.patient_id
       ORDER BY c.case_code`
    );
    res.json({ cases: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRoles('DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { patientId, specialtyCode, diagnosis, lockToken } = req.body || {};
    if (!patientId || !specialtyCode) throw badRequest('patientId and specialtyCode are required');

    await requireLockToken(patientId, req.user.userId, lockToken || req.headers['x-lock-token']);

    const spec = await pool.query('SELECT * FROM specialties WHERE code = $1', [specialtyCode]);
    if (spec.rows.length === 0) throw badRequest('Unknown specialty');
    await assertSpecialtyClinicalAccess(req.user, specialtyCode);

    const specialist = await pool.query(
      `SELECT sp.specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id
       WHERE u.user_id = $1 AND sp.specialty_id = $2`,
      [req.user.userId, spec.rows[0].specialty_id]
    );
    if (specialist.rows.length === 0 && req.user.role !== 'SYSTEM_ADMIN') {
      throw badRequest('No specialist profile for this specialty');
    }

    let specialistId = specialist.rows[0]?.specialist_id;
    if (!specialistId) {
      const any = await pool.query(
        'SELECT specialist_id FROM specialists WHERE specialty_id = $1 LIMIT 1',
        [spec.rows[0].specialty_id]
      );
      specialistId = any.rows[0]?.specialist_id;
    }
    if (!specialistId) throw badRequest('No specialist available for specialty');

    const count = await pool.query(
      `SELECT COUNT(*)::int AS n FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id
       WHERE s.code = $1`,
      [specialtyCode]
    );
    const caseCode = `${spec.rows[0].case_code_prefix}-${String(count.rows[0].n + 1).padStart(3, '0')}`;

    const { rows } = await pool.query(
      `INSERT INTO cases (case_code, patient_id, specialty_id, responsible_specialist_id, primary_diagnosis, status)
       VALUES ($1, $2, $3, $4, $5, 'OPEN')
       RETURNING *`,
      [caseCode, patientId, spec.rows[0].specialty_id, specialistId, diagnosis || null]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'CASE',
      entityId: caseCode,
      action: 'CREATE',
    });
    res.status(201).json({ case: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch('/:caseId/status', requireRoles('DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'), async (req, res, next) => {
  try {
    const caseId = Number(req.params.caseId);
    const { status } = req.body || {};
    const allowed = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED'];
    if (!allowed.includes(status)) throw badRequest(`status must be one of ${allowed.join(', ')}`);

    const existing = await pool.query(
      `SELECT c.*, s.code AS specialty_code FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id
       WHERE c.case_id = $1`,
      [caseId]
    );
    if (existing.rows.length === 0) throw notFound('Case not found');

    if (['DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST'].includes(req.user.role)) {
      await assertSpecialtyClinicalAccess(req.user, existing.rows[0].specialty_code);
    }

    const completedDate = status === 'COMPLETED' ? new Date().toISOString().slice(0, 10) : null;
    const { rows } = await pool.query(
      `UPDATE cases SET status = $2::varchar(24),
         completed_date = CASE WHEN $2::text = 'COMPLETED' THEN COALESCE(completed_date, $3::date) ELSE completed_date END
       WHERE case_id = $1
       RETURNING *`,
      [caseId, status, completedDate]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'CASE',
      entityId: rows[0].case_code,
      action: 'STATUS_CHANGE',
      details: { status },
    });
    res.json({ case: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:caseId/records', requireRoles('DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const caseId = Number(req.params.caseId);
    const { visitDate, observations, doctorNotes, progressNotes, specialtyData } = req.body || {};

    const c = await pool.query(
      `SELECT c.*, s.code AS specialty_code, c.patient_id
       FROM cases c JOIN specialties s ON s.specialty_id = c.specialty_id
       WHERE c.case_id = $1`,
      [caseId]
    );
    if (c.rows.length === 0) throw notFound('Case not found');
    await assertSpecialtyClinicalAccess(req.user, c.rows[0].specialty_code);
    await requireLockToken(c.rows[0].patient_id, req.user.userId, req.headers['x-lock-token']);

    const data = specialtyData || {};
    if (c.rows[0].specialty_code === 'DENTISTRY' && !data.treatment_type) {
      throw badRequest('Dentistry specialty_data.treatment_type is required');
    }
    if (c.rows[0].specialty_code === 'PODIATRY' && !data.affected_area) {
      throw badRequest('Podiatry specialty_data.affected_area is required');
    }

    const { rows } = await pool.query(
      `INSERT INTO clinical_records (case_id, visit_date, observations, doctor_notes, progress_notes, specialty_data)
       VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [caseId, visitDate || null, observations || null, doctorNotes || null, progressNotes || doctorNotes || null, JSON.stringify(data)]
    );
    res.status(201).json({ record: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:caseId/plans', requireRoles('DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const caseId = Number(req.params.caseId);
    const { summary, estimatedCost, plannedSessions } = req.body || {};
    if (!summary || estimatedCost == null) throw badRequest('summary and estimatedCost are required');
    if (Number(estimatedCost) < 0) throw badRequest('estimatedCost must be >= 0');

    const c = await pool.query(
      `SELECT c.*, s.code AS specialty_code FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id WHERE c.case_id = $1`,
      [caseId]
    );
    if (c.rows.length === 0) throw notFound('Case not found');
    await assertSpecialtyClinicalAccess(req.user, c.rows[0].specialty_code);

    const { rows } = await pool.query(
      `INSERT INTO treatment_plans (case_id, summary, planned_sessions, estimated_cost, approval_status)
       VALUES ($1, $2, COALESCE($3, 1), $4, 'PROPOSED')
       RETURNING *`,
      [caseId, summary, plannedSessions || 1, estimatedCost]
    );

    const finance = await pool.query(
      `SELECT COALESCE(SUM(approved_amount), 0) AS budget
       FROM budgets WHERE patient_id = $1 AND scope = 'PATIENT'`,
      [c.rows[0].patient_id]
    );
    const estTotal = await pool.query(
      `SELECT COALESCE(SUM(tp.estimated_cost), 0) AS total
       FROM treatment_plans tp JOIN cases cs ON cs.case_id = tp.case_id
       WHERE cs.patient_id = $1 AND tp.approval_status <> 'REJECTED'`,
      [c.rows[0].patient_id]
    );
    const overBudget = Number(estTotal.rows[0].total) > Number(finance.rows[0].budget);
    const overBudgetWarning = overBudget
      ? `Total estimates €${Number(estTotal.rows[0].total).toFixed(2)} exceed approved budget €${Number(finance.rows[0].budget).toFixed(2)}`
      : null;

    res.status(201).json({ plan: rows[0], overBudget, overBudgetWarning });
  } catch (err) {
    next(err);
  }
});

router.get('/:caseId/records', async (req, res, next) => {
  try {
    const caseId = Number(req.params.caseId);
    const c = await pool.query(
      `SELECT c.*, s.code AS specialty_code FROM cases c
       JOIN specialties s ON s.specialty_id = c.specialty_id WHERE c.case_id = $1`,
      [caseId]
    );
    if (c.rows.length === 0) throw notFound('Case not found');

    const canSee = req.user.role === 'SYSTEM_ADMIN'
      || req.user.role === specialtyRoleForCode(c.rows[0].specialty_code);

    const { rows } = await pool.query(
      'SELECT * FROM clinical_records WHERE case_id = $1 ORDER BY visit_date DESC',
      [caseId]
    );
    if (!canSee) {
      await assertSpecialtyClinicalAccess(req.user, c.rows[0].specialty_code);
    }
    res.json({ records: rows });
  } catch (err) {
    next(err);
  }
});

export default router;
