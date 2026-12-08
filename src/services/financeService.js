import { pool } from '../db/pool.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

export async function getPatientFinancialSummary(patientId) {
  const { rows } = await pool.query(
    `WITH actuals AS (
       SELECT COALESCE(SUM(amount), 0) AS total_actual
       FROM financial_transactions
       WHERE patient_id = $1 AND transaction_type = 'ACTUAL'
     ),
     payments AS (
       SELECT COALESCE(SUM(amount), 0) AS total_paid
       FROM financial_transactions
       WHERE patient_id = $1 AND transaction_type = 'PAYMENT'
     ),
     refunds AS (
       SELECT COALESCE(SUM(amount), 0) AS total_refunded
       FROM financial_transactions
       WHERE patient_id = $1 AND transaction_type = 'REFUND'
     ),
     estimates AS (
       SELECT COALESCE(SUM(tp.estimated_cost), 0) AS total_estimated
       FROM treatment_plans tp
       JOIN cases c ON c.case_id = tp.case_id
       WHERE c.patient_id = $1 AND tp.approval_status <> 'REJECTED'
     ),
     budget AS (
       SELECT COALESCE(SUM(approved_amount), 0) AS approved_budget
       FROM budgets
       WHERE patient_id = $1 AND scope = 'PATIENT'
     )
     SELECT
       b.approved_budget,
       e.total_estimated,
       a.total_actual,
       b.approved_budget - a.total_actual AS remaining_budget,
       p.total_paid - r.total_refunded AS total_paid,
       a.total_actual - (p.total_paid - r.total_refunded) AS outstanding_balance
     FROM actuals a, payments p, refunds r, estimates e, budget b`,
    [patientId]
  );
  return rows[0];
}

export async function calculateSpecialistPayment({ caseId, actorUserId }) {
  const caseRes = await pool.query(
    `SELECT c.case_id, c.case_code, c.status, c.responsible_specialist_id, c.specialty_id,
            s.specialist_rate_percent, sp.specialist_id
     FROM cases c
     JOIN specialties s ON s.specialty_id = c.specialty_id
     JOIN specialists sp ON sp.specialist_id = c.responsible_specialist_id
     WHERE c.case_id = $1`,
    [caseId]
  );
  if (caseRes.rows.length === 0) throw notFound(`Case ${caseId} not found`);
  const c = caseRes.rows[0];
  if (!['COMPLETED', 'CLOSED'].includes(c.status)) {
    throw badRequest(`Case ${c.case_code} must be COMPLETED before specialist payment`);
  }

  const dup = await pool.query(
    `SELECT 1 FROM specialist_payments
     WHERE case_id = $1 AND specialist_id = $2 AND status <> 'CANCELLED'`,
    [caseId, c.specialist_id]
  );
  if (dup.rows.length > 0) {
    throw conflict(`Specialist payment already exists for case ${c.case_code}`);
  }

  const actualRes = await pool.query(
    `SELECT COALESCE(SUM(amount), 0) AS actual
     FROM financial_transactions
     WHERE case_id = $1 AND transaction_type = 'ACTUAL'`,
    [caseId]
  );
  const actual = Number(actualRes.rows[0].actual);
  if (actual <= 0) throw badRequest('Case has no ACTUAL cost to base payment on');

  const rate = Number(c.specialist_rate_percent);
  const calculated = Math.round(actual * rate) / 100;

  const codeRes = await pool.query(`SELECT nextval('seq_payment_code') AS n`);
  const paymentCode = `PAY-${String(codeRes.rows[0].n).padStart(3, '0')}`;

  const { rows } = await pool.query(
    `INSERT INTO specialist_payments (
       payment_code, specialist_id, case_id, actual_basis, rate_percent, calculated_amount, status
     ) VALUES ($1, $2, $3, $4, $5, $6, 'CALCULATED')
     RETURNING *`,
    [paymentCode, c.specialist_id, caseId, actual, rate, calculated]
  );

  await writeAuditLog(pool, {
    actorUserId,
    entityType: 'SPECIALIST_PAYMENT',
    entityId: paymentCode,
    action: 'CALCULATE_PAYMENT',
    details: { actual, rate, calculated },
  });

  return rows[0];
}
