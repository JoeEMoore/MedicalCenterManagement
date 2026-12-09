import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import {
  calculateSpecialistPayment, checkBudgetOverage,
  getCaseFinancialBreakdown, getPatientFinancialSummary,
} from '../services/financeService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/patients/:patientId/summary', async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const pat = await pool.query('SELECT patient_id, patient_code, full_name FROM patients WHERE patient_id = $1', [patientId]);
    if (pat.rows.length === 0) throw notFound('Patient not found');
    res.json({
      patient: pat.rows[0],
      summary: await getPatientFinancialSummary(patientId),
      caseFinance: await getCaseFinancialBreakdown(patientId),
    });
  } catch (err) { next(err); }
});

router.post('/budgets', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { patientId, caseId, scope, approvedAmount, notes } = req.body || {};
    if (!patientId || !scope || approvedAmount == null) throw badRequest('patientId, scope, approvedAmount required');
    if (!['PATIENT', 'CASE'].includes(scope)) throw badRequest('scope must be PATIENT or CASE');
    if (scope === 'CASE' && !caseId) throw badRequest('caseId required for CASE budget');
    const { rows } = await pool.query(
      `INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [patientId, scope === 'CASE' ? caseId : null, scope, approvedAmount, notes || null]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'BUDGET', entityId: rows[0].budget_id, action: 'CREATE',
      details: { scope, approvedAmount },
    });
    res.status(201).json({ budget: rows[0] });
  } catch (err) { next(err); }
});

router.post('/invoices', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { patientId, caseId, totalAmount, notes } = req.body || {};
    if (!patientId || totalAmount == null) throw badRequest('patientId and totalAmount required');
    if (Number(totalAmount) < 0) throw badRequest('totalAmount must be >= 0');
    const seq = await pool.query(`SELECT nextval('seq_invoice_number') AS n`);
    const invoiceNumber = `INV-2026-${String(seq.rows[0].n).padStart(4, '0')}`;
    const { rows } = await pool.query(
      `INSERT INTO invoices (invoice_number, patient_id, case_id, total_amount, status, notes, created_by)
       VALUES ($1,$2,$3,$4,'ISSUED',$5,$6) RETURNING *`,
      [invoiceNumber, patientId, caseId || null, totalAmount, notes || null, req.user.userId]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'INVOICE', entityId: invoiceNumber, action: 'CREATE',
      details: { totalAmount },
    });
    res.status(201).json({ invoice: rows[0] });
  } catch (err) { next(err); }
});

router.post('/transactions', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN', 'DENTIST', 'PODIATRIST'), async (req, res, next) => {
  try {
    const { patientId, caseId, invoiceId, transactionType, amount, paymentMethod, notes, varianceReason } = req.body || {};
    if (!patientId || !transactionType || amount == null) throw badRequest('patientId, transactionType, amount required');
    if (!['ACTUAL', 'PAYMENT', 'REFUND'].includes(transactionType)) throw badRequest('Invalid transactionType');
    if (Number(amount) <= 0) throw badRequest('amount must be > 0');
    if (['DENTIST', 'PODIATRIST'].includes(req.user.role) && transactionType !== 'ACTUAL') {
      throw badRequest('Specialists may only record ACTUAL costs');
    }

    let budgetWarning = null;
    if (transactionType === 'ACTUAL') {
      if (caseId) {
        const est = await pool.query(
          `SELECT COALESCE(SUM(estimated_cost),0) AS estimated FROM treatment_plans
           WHERE case_id = $1 AND approval_status <> 'REJECTED'`,
          [caseId]
        );
        const estimated = Number(est.rows[0].estimated);
        if (estimated > 0 && Number(amount) !== estimated && !(varianceReason || '').trim()) {
          throw badRequest('varianceReason required when actual differs from estimate');
        }
      }
      const check = await checkBudgetOverage({ patientId, additionalAmount: amount });
      if (check.overBudget) budgetWarning = check.message;
    }

    if (transactionType === 'PAYMENT') {
      const summary = await getPatientFinancialSummary(patientId);
      const outstanding = Number(summary.outstanding_balance);
      if (Number(amount) > outstanding + 0.001) {
        throw badRequest(`Payment €${amount} exceeds outstanding balance €${outstanding}`);
      }
    }

    const { rows } = await pool.query(
      `INSERT INTO financial_transactions (
         patient_id, case_id, invoice_id, transaction_type, amount, variance_reason, payment_method, notes, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [patientId, caseId || null, invoiceId || null, transactionType, amount, varianceReason || null, paymentMethod || null, notes || null, req.user.userId]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'FINANCIAL_TRANSACTION', entityId: rows[0].transaction_id, action: 'CREATE',
      details: { transactionType, amount, budgetWarning },
    });
    res.status(201).json({ transaction: rows[0], budgetWarning });
  } catch (err) { next(err); }
});

router.get('/transactions', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN', 'ADMIN_RECEPTIONIST'), async (req, res, next) => {
  try {
    const patientId = req.query.patientId ? Number(req.query.patientId) : null;
    const { rows } = await pool.query(
      `SELECT ft.*, p.patient_code, c.case_code FROM financial_transactions ft
       JOIN patients p ON p.patient_id = ft.patient_id
       LEFT JOIN cases c ON c.case_id = ft.case_id
       WHERE ($1::bigint IS NULL OR ft.patient_id = $1)
       ORDER BY ft.transaction_date DESC`,
      [patientId]
    );
    res.json({ transactions: rows });
  } catch (err) { next(err); }
});

router.post('/cases/:caseId/approve', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const caseId = Number(req.params.caseId);
    const { rows } = await pool.query(
      `UPDATE cases SET finance_approved = TRUE, finance_approved_by = $2, finance_approved_at = now()
       WHERE case_id = $1 AND status IN ('COMPLETED', 'CLOSED')
       RETURNING *`,
      [caseId, req.user.userId]
    );
    if (rows.length === 0) throw badRequest('Case not found or not COMPLETED');
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'CASE', entityId: rows[0].case_code, action: 'APPROVE',
      reason: 'Finance approved for specialist payment',
    });
    res.json({ case: rows[0] });
  } catch (err) { next(err); }
});

router.get('/specialist-payments', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT spay.*, c.case_code, u.full_name AS specialist_name, s.code AS specialty_code,
              approver.full_name AS approved_by_name
       FROM specialist_payments spay
       JOIN cases c ON c.case_id = spay.case_id
       JOIN specialists sp ON sp.specialist_id = spay.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = c.specialty_id
       LEFT JOIN users approver ON approver.user_id = spay.approved_by_user_id
       ORDER BY spay.payment_code`
    );
    res.json({ payments: rows });
  } catch (err) { next(err); }
});

router.post('/specialist-payments/calculate', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { caseId } = req.body || {};
    if (!caseId) throw badRequest('caseId required');
    res.status(201).json({ payment: await calculateSpecialistPayment({ caseId, actorUserId: req.user.userId }) });
  } catch (err) { next(err); }
});

router.patch('/specialist-payments/:paymentId/status', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const paymentId = Number(req.params.paymentId);
    const { status, paymentReference } = req.body || {};
    if (!['APPROVED', 'PAID', 'CANCELLED'].includes(status)) throw badRequest('Invalid status');
    const { rows } = await pool.query(
      `UPDATE specialist_payments SET
         status = $2::text,
         approved_by_user_id = CASE WHEN $2::text IN ('APPROVED','PAID') THEN COALESCE(approved_by_user_id, $3) ELSE approved_by_user_id END,
         approved_at = CASE WHEN $2::text IN ('APPROVED','PAID') THEN COALESCE(approved_at, now()) ELSE approved_at END,
         payment_reference = COALESCE($4, payment_reference)
       WHERE payment_id = $1 RETURNING *`,
      [paymentId, status, req.user.userId, paymentReference || null]
    );
    if (rows.length === 0) throw notFound('Payment not found');
    res.json({ payment: rows[0] });
  } catch (err) { next(err); }
});

router.patch('/specialties/:code/payment-rule', requireRoles('SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'), async (req, res, next) => {
  try {
    const { paymentCalcType, ratePercent, fixedFeeAmount } = req.body || {};
    if (paymentCalcType && !['PERCENTAGE', 'FIXED_FEE'].includes(paymentCalcType)) {
      throw badRequest('paymentCalcType must be PERCENTAGE or FIXED_FEE');
    }
    const { rows } = await pool.query(
      `UPDATE specialties SET
         payment_calc_type = COALESCE($2, payment_calc_type),
         specialist_rate_percent = COALESCE($3, specialist_rate_percent),
         fixed_fee_amount = COALESCE($4, fixed_fee_amount)
       WHERE code = $1 RETURNING *`,
      [req.params.code, paymentCalcType || null, ratePercent ?? null, fixedFeeAmount ?? null]
    );
    if (rows.length === 0) throw notFound('Specialty not found');
    res.json({ specialty: rows[0] });
  } catch (err) { next(err); }
});

/** Case-level and period-based financial report */
router.get('/reports', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN', 'ADMIN_RECEPTIONIST'), async (req, res, next) => {
  try {
    const from = req.query.from || '1970-01-01';
    const to = req.query.to || '2999-12-31';
    const cases = await pool.query(
      `SELECT c.case_code, c.status, c.finance_approved, p.patient_code, p.full_name AS patient_name,
              s.name AS specialty_name,
              COALESCE((SELECT SUM(estimated_cost) FROM treatment_plans tp WHERE tp.case_id = c.case_id AND tp.approval_status <> 'REJECTED'),0) AS estimated,
              COALESCE((SELECT SUM(amount) FROM financial_transactions ft WHERE ft.case_id = c.case_id AND ft.transaction_type = 'ACTUAL'),0) AS actual,
              COALESCE((SELECT SUM(total_amount) FROM invoices i WHERE i.case_id = c.case_id AND i.status <> 'VOID'),0) AS invoiced,
              COALESCE((SELECT SUM(amount) FROM financial_transactions ft WHERE ft.case_id = c.case_id AND ft.transaction_type = 'PAYMENT'),0) AS paid,
              spay.payment_code, spay.calculated_amount, spay.status AS payment_status, spay.calculated_at
       FROM cases c
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialties s ON s.specialty_id = c.specialty_id
       LEFT JOIN specialist_payments spay ON spay.case_id = c.case_id AND spay.status <> 'CANCELLED'
       WHERE c.opened_date BETWEEN $1::date AND $2::date
       ORDER BY c.case_code`,
      [from, to]
    );
    const periodPayments = await pool.query(
      `SELECT spay.payment_code, spay.calculated_amount, spay.status, spay.calculated_at,
              c.case_code, u.full_name AS specialist_name
       FROM specialist_payments spay
       JOIN cases c ON c.case_id = spay.case_id
       JOIN specialists sp ON sp.specialist_id = spay.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       WHERE spay.calculated_at::date BETWEEN $1::date AND $2::date
       ORDER BY spay.calculated_at`,
      [from, to]
    );
    res.json({ from, to, cases: cases.rows, specialistPayments: periodPayments.rows });
  } catch (err) { next(err); }
});

export default router;
