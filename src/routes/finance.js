import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { calculateSpecialistPayment, getPatientFinancialSummary } from '../services/financeService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/patients/:patientId/summary', async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const pat = await pool.query('SELECT patient_id, patient_code, full_name FROM patients WHERE patient_id = $1', [patientId]);
    if (pat.rows.length === 0) throw notFound('Patient not found');
    const summary = await getPatientFinancialSummary(patientId);
    res.json({ patient: pat.rows[0], summary });
  } catch (err) {
    next(err);
  }
});

router.post('/budgets', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { patientId, caseId, scope, approvedAmount, notes } = req.body || {};
    if (!patientId || !scope || approvedAmount == null) {
      throw badRequest('patientId, scope, approvedAmount required');
    }
    if (!['PATIENT', 'CASE'].includes(scope)) throw badRequest('scope must be PATIENT or CASE');
    if (scope === 'CASE' && !caseId) throw badRequest('caseId required for CASE budget');
    if (Number(approvedAmount) < 0) throw badRequest('approvedAmount must be >= 0');

    const { rows } = await pool.query(
      `INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [patientId, scope === 'CASE' ? caseId : null, scope, approvedAmount, notes || null]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'BUDGET',
      entityId: rows[0].budget_id,
      action: 'CREATE',
      details: { scope, approvedAmount },
    });
    res.status(201).json({ budget: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/transactions', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN', 'DENTIST', 'PODIATRIST'), async (req, res, next) => {
  try {
    const { patientId, caseId, transactionType, amount, paymentMethod, notes } = req.body || {};
    if (!patientId || !transactionType || amount == null) {
      throw badRequest('patientId, transactionType, amount required');
    }
    if (!['ACTUAL', 'PAYMENT', 'REFUND'].includes(transactionType)) {
      throw badRequest('transactionType must be ACTUAL, PAYMENT, or REFUND');
    }
    if (Number(amount) <= 0) throw badRequest('amount must be > 0');

    // Specialists may only post ACTUAL for their own cases; finance posts payments
    if (['DENTIST', 'PODIATRIST'].includes(req.user.role) && transactionType !== 'ACTUAL') {
      throw badRequest('Specialists may only record ACTUAL costs');
    }
    if (req.user.role === 'FINANCE_ACCOUNTANT' && transactionType === 'ACTUAL') {
      // allow finance to record actuals too for course simplicity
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
         patient_id, case_id, transaction_type, amount, payment_method, notes, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [patientId, caseId || null, transactionType, amount, paymentMethod || null, notes || null, req.user.userId]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'FINANCIAL_TRANSACTION',
      entityId: rows[0].transaction_id,
      action: 'CREATE',
      details: { transactionType, amount },
    });
    res.status(201).json({ transaction: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/transactions', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN', 'ADMIN_RECEPTIONIST'), async (req, res, next) => {
  try {
    const patientId = req.query.patientId ? Number(req.query.patientId) : null;
    const { rows } = await pool.query(
      `SELECT ft.*, p.patient_code, c.case_code
       FROM financial_transactions ft
       JOIN patients p ON p.patient_id = ft.patient_id
       LEFT JOIN cases c ON c.case_id = ft.case_id
       WHERE ($1::bigint IS NULL OR ft.patient_id = $1)
       ORDER BY ft.transaction_date DESC`,
      [patientId]
    );
    res.json({ transactions: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/specialist-payments', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT spay.*, c.case_code, u.full_name AS specialist_name, s.code AS specialty_code
       FROM specialist_payments spay
       JOIN cases c ON c.case_id = spay.case_id
       JOIN specialists sp ON sp.specialist_id = spay.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = c.specialty_id
       ORDER BY spay.payment_code`
    );
    res.json({ payments: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/specialist-payments/calculate', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { caseId } = req.body || {};
    if (!caseId) throw badRequest('caseId required');
    const payment = await calculateSpecialistPayment({ caseId, actorUserId: req.user.userId });
    res.status(201).json({ payment });
  } catch (err) {
    next(err);
  }
});

router.patch('/specialist-payments/:paymentId/status', requireRoles('FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const paymentId = Number(req.params.paymentId);
    const { status } = req.body || {};
    if (!['APPROVED', 'PAID', 'CANCELLED'].includes(status)) {
      throw badRequest('status must be APPROVED, PAID, or CANCELLED');
    }
    const { rows } = await pool.query(
      `UPDATE specialist_payments SET status = $2 WHERE payment_id = $1 RETURNING *`,
      [paymentId, status]
    );
    if (rows.length === 0) throw notFound('Payment not found');
    res.json({ payment: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch('/specialties/:code/rate', requireRoles('SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'), async (req, res, next) => {
  try {
    const { ratePercent } = req.body || {};
    if (ratePercent == null || Number(ratePercent) < 0 || Number(ratePercent) > 100) {
      throw badRequest('ratePercent must be 0–100');
    }
    const { rows } = await pool.query(
      `UPDATE specialties SET specialist_rate_percent = $2 WHERE code = $1 RETURNING *`,
      [req.params.code, ratePercent]
    );
    if (rows.length === 0) throw notFound('Specialty not found');
    res.json({ specialty: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
