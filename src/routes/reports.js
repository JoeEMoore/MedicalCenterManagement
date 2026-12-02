import express from 'express';
import { pool } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, isSpecialistRole, requireRoles } from '../middleware/rbac.js';

const router = express.Router();
router.use(authenticate);

// Role-aware dashboard summary (Appendix H)
router.get('/dashboard', async (req, res, next) => {
  try {
    const kpiRes = await pool.query('SELECT * FROM v_admin_dashboard_kpis');
    const kpis = kpiRes.rows[0];

    const aptParams = [];
    let aptFilter = '';
    if (isSpecialistRole(req.user.roleCode) && req.user.specialistId) {
      aptParams.push(req.user.specialistId);
      aptFilter = `AND a.specialist_id = $1`;
    }

    const todayScheduleRes = await pool.query(
      `SELECT a.appointment_id, a.appointment_code, a.scheduled_start, a.scheduled_end,
              a.duration_minutes, a.appointment_type, a.status,
              p.patient_id, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              sp.name AS specialty_name, u.full_name AS specialist_name, r.name AS room_name
       FROM appointments a
       JOIN patients p ON p.patient_id = a.patient_id
       JOIN specialists s ON s.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = s.user_id
       JOIN specialties sp ON sp.specialty_id = a.specialty_id
       LEFT JOIN rooms r ON r.room_id = a.room_id
       WHERE a.scheduled_start::date = CURRENT_DATE ${aptFilter}
       ORDER BY a.scheduled_start ASC`,
      aptParams
    );

    const pendingAuditsRes = await pool.query(
      `SELECT c.case_id, c.case_code, c.status, c.completed_date,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              sp.name AS specialty_name, u.full_name AS specialist_name,
              vfs.estimated_cost, vfs.actual_cost, vfs.cost_variance
       FROM clinical_cases c
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialties sp ON sp.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = s.user_id
       LEFT JOIN v_case_financial_summary vfs ON vfs.case_id = c.case_id
       WHERE c.status IN ('COMPLETED', 'SUBMITTED_FOR_AUDIT')
       ORDER BY c.completed_date DESC NULLS LAST`
    );

    const budgetAlertsRes = await pool.query(
      `SELECT tp.plan_id, tp.case_id, tp.estimated_cost, tp.approval_status,
              c.case_code, p.patient_id, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name
       FROM treatment_plans tp
       JOIN clinical_cases c ON c.case_id = tp.case_id
       JOIN patients p ON p.patient_id = c.patient_id
       WHERE tp.budget_overrun_flagged = TRUE AND tp.approval_status IN ('PROPOSED', 'DRAFT')
       ORDER BY tp.created_at DESC`
    );

    const activeLocksRes = await pool.query(
      `SELECT rl.lock_id, rl.patient_id, rl.locked_at, rl.expires_at,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS locked_by_name, u.role_code AS locked_by_role
       FROM record_locks rl
       JOIN patients p ON p.patient_id = rl.patient_id
       JOIN users u ON u.user_id = rl.locked_by_user_id
       WHERE rl.status = 'ACTIVE' AND rl.expires_at > now()
       ORDER BY rl.locked_at DESC`
    );

    res.json({
      kpis,
      todaysAppointments: todayScheduleRes.rows,
      pendingAuditQueue: pendingAuditsRes.rows,
      budgetAlerts: budgetAlertsRes.rows,
      activeLocks: activeLocksRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// Reports (Admin/Receptionist, Finance, System Admin)
router.get('/reports/patient-financial', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.FINANCE_ACCOUNTANT, ROLES.SYSTEM_ADMIN), async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM v_patient_financial_summary ORDER BY patient_code ASC');
    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/case-audits', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.FINANCE_ACCOUNTANT, ROLES.SYSTEM_ADMIN), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT vfs.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS specialist_name,
              ca.audit_code, ca.audit_status, ca.audited_at
       FROM v_case_financial_summary vfs
       JOIN clinical_cases c ON c.case_id = vfs.case_id
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialists s ON s.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = s.user_id
       LEFT JOIN LATERAL (
         SELECT audit_code, audit_status, audited_at
         FROM case_audits WHERE case_id = c.case_id
         ORDER BY audited_at DESC LIMIT 1
       ) ca ON TRUE
       ORDER BY c.case_code ASC`
    );
    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/specialist-payments', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.FINANCE_ACCOUNTANT, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];
    if (req.query.from) {
      params.push(String(req.query.from));
      conditions.push(`spay.calculated_at::date >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      conditions.push(`spay.calculated_at::date <= $${params.length}::date`);
    }
    if (req.query.specialtyId) {
      params.push(Number(req.query.specialtyId));
      conditions.push(`c.specialty_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT spay.payment_code, spay.eligible_amount, spay.calculation_basis,
              spay.applied_rate, spay.calculated_amount, spay.status, spay.calculated_at,
              spay.payment_reference,
              c.case_code, sp.name AS specialty_name,
              u.full_name AS specialist_name,
              ca.audit_code
       FROM specialist_payments spay
       JOIN clinical_cases c ON c.case_id = spay.case_id
       JOIN specialties sp ON sp.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = spay.specialist_id
       JOIN users u ON u.user_id = s.user_id
       JOIN case_audits ca ON ca.case_audit_id = spay.case_audit_id
       ${where}
       ORDER BY spay.calculated_at DESC`,
      params
    );

    const totalAmount = rows
      .filter((r) => r.status !== 'CANCELLED')
      .reduce((sum, r) => sum + Number(r.calculated_amount), 0);

    res.json({ rows, totalCalculatedAmount: Math.round(totalAmount * 100) / 100 });
  } catch (err) {
    next(err);
  }
});

router.get('/reports/appointments', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.FINANCE_ACCOUNTANT, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];
    if (req.query.from) {
      params.push(String(req.query.from));
      conditions.push(`a.scheduled_start::date >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      conditions.push(`a.scheduled_start::date <= $${params.length}::date`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT a.appointment_code, a.scheduled_start, a.duration_minutes, a.appointment_type, a.status,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              sp.name AS specialty_name, u.full_name AS specialist_name, r.name AS room_name
       FROM appointments a
       JOIN patients p ON p.patient_id = a.patient_id
       JOIN specialists s ON s.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = s.user_id
       JOIN specialties sp ON sp.specialty_id = a.specialty_id
       LEFT JOIN rooms r ON r.room_id = a.room_id
       ${where}
       ORDER BY a.scheduled_start DESC`,
      params
    );
    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

export default router;
