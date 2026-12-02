import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, isSpecialistRole, logAccessDenied, requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, forbidden, notFound, unprocessable } from '../utils/errors.js';

const router = express.Router();
router.use(authenticate);

// Patient consolidated financial summary + case breakdown
router.get('/patients/:patientId/summary', async (req, res, next) => {
  try {
    const patientId = Number(req.params.patientId);
    const patRes = await pool.query('SELECT * FROM v_patient_financial_summary WHERE patient_id = $1', [patientId]);
    if (patRes.rows.length === 0) {
      throw notFound('Patient financial summary not found');
    }

    const casesRes = await pool.query(
      'SELECT * FROM v_case_financial_summary WHERE patient_id = $1 ORDER BY case_code ASC',
      [patientId]
    );
    const budgetsRes = await pool.query(
      `SELECT b.*, u.full_name AS approved_by_name
       FROM budgets b LEFT JOIN users u ON u.user_id = b.approved_by_user_id
       WHERE b.patient_id = $1 ORDER BY b.scope DESC, b.created_at DESC`,
      [patientId]
    );
    const invRes = await pool.query(
      `SELECT i.*, c.case_code
       FROM invoices i LEFT JOIN clinical_cases c ON c.case_id = i.case_id
       WHERE i.patient_id = $1 ORDER BY i.issued_date DESC, i.invoice_id DESC`,
      [patientId]
    );
    const txRes = await pool.query(
      `SELECT ft.*, i.invoice_number, c.case_code
       FROM financial_transactions ft
       LEFT JOIN invoices i ON i.invoice_id = ft.invoice_id
       LEFT JOIN clinical_cases c ON c.case_id = ft.case_id
       WHERE ft.patient_id = $1 ORDER BY ft.transaction_date DESC, ft.transaction_id DESC`,
      [patientId]
    );

    res.json({
      summary: patRes.rows[0],
      caseBreakdown: casesRes.rows,
      budgets: budgetsRes.rows,
      invoices: invRes.rows,
      transactions: txRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

// Budgets
router.get('/budgets', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];
    if (req.query.patientId) {
      params.push(Number(req.query.patientId));
      conditions.push(`b.patient_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT b.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              c.case_code, u.full_name AS approved_by_name
       FROM budgets b
       JOIN patients p ON p.patient_id = b.patient_id
       LEFT JOIN clinical_cases c ON c.case_id = b.case_id
       LEFT JOIN users u ON u.user_id = b.approved_by_user_id
       ${where}
       ORDER BY b.created_at DESC`,
      params
    );
    res.json({ budgets: rows });
  } catch (err) {
    next(err);
  }
});

const createBudgetSchema = z.object({
  patientId: z.number().int().positive(),
  caseId: z.number().int().positive().optional().nullable(),
  scope: z.enum(['PATIENT', 'CASE']),
  allocatedAmount: z.number().nonnegative(),
  approvedAmount: z.number().nonnegative().optional(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  autoApprove: z.boolean().optional(),
});

router.post('/budgets', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.FINANCE_ACCOUNTANT, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const input = createBudgetSchema.parse(req.body);
    if (input.scope === 'CASE' && !input.caseId) {
      throw badRequest('caseId is required when scope is CASE');
    }
    if (input.scope === 'PATIENT' && input.caseId) {
      throw badRequest('caseId must be omitted when scope is PATIENT');
    }

    const canApprove = req.user.roleCode === ROLES.FINANCE_ACCOUNTANT || req.user.roleCode === ROLES.SYSTEM_ADMIN;
    const approveNow = Boolean(input.autoApprove && canApprove);

    const created = await withTransaction(async (client) => {
      const approvedAmount = input.approvedAmount ?? input.allocatedAmount;
      const { rows } = await client.query(
        `INSERT INTO budgets (
           patient_id, case_id, scope, allocated_amount, approved_amount,
           effective_from, effective_to, approval_status, approved_by_user_id, approved_at,
           notes, created_by_user_id
         ) VALUES (
           $1, $2, $3, $4, $5,
           COALESCE($6::date, CURRENT_DATE), $7::date,
           $8, $9, CASE WHEN $8 = 'APPROVED' THEN now() ELSE NULL END,
           $10, $11
         )
         RETURNING *`,
        [
          input.patientId,
          input.caseId || null,
          input.scope,
          input.allocatedAmount,
          approvedAmount,
          input.effectiveFrom || null,
          input.effectiveTo || null,
          approveNow ? 'APPROVED' : 'PENDING',
          approveNow ? req.user.userId : null,
          input.notes || null,
          req.user.userId,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'BUDGET',
        entityId: rows[0].budget_id,
        action: approveNow ? 'APPROVE' : 'CREATE',
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.status(201).json({ budget: created });
  } catch (err) {
    next(err);
  }
});

router.patch('/budgets/:id/approve', requireRoles(ROLES.FINANCE_ACCOUNTANT, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const budgetId = Number(req.params.id);
    const { approvalStatus = 'APPROVED', approvedAmount, notes } = req.body || {};
    if (!['APPROVED', 'REJECTED'].includes(approvalStatus)) {
      throw badRequest('approvalStatus must be APPROVED or REJECTED');
    }

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query('SELECT * FROM budgets WHERE budget_id = $1 FOR UPDATE', [budgetId]);
      if (prevRes.rows.length === 0) {
        throw notFound('Budget not found');
      }
      const prev = prevRes.rows[0];
      const nextApproved = approvedAmount !== undefined ? Number(approvedAmount) : Number(prev.approved_amount);
      if (nextApproved < 0) {
        throw badRequest('approvedAmount cannot be negative');
      }

      const { rows } = await client.query(
        `UPDATE budgets
         SET approval_status = $2,
             approved_amount = $3,
             approved_by_user_id = $4,
             approved_at = now(),
             notes = COALESCE($5, notes),
             version = version + 1
         WHERE budget_id = $1
         RETURNING *`,
        [budgetId, approvalStatus, nextApproved, req.user.userId, notes || null]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'BUDGET',
        entityId: budgetId,
        action: approvalStatus === 'APPROVED' ? 'APPROVE' : 'REJECT',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ budget: updated });
  } catch (err) {
    next(err);
  }
});

// Invoices
router.get('/invoices', requireRoles(ROLES.FINANCE_ACCOUNTANT, ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];
    if (req.query.patientId) {
      params.push(Number(req.query.patientId));
      conditions.push(`i.patient_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT i.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              c.case_code,
              COALESCE((
                SELECT SUM(CASE WHEN ft.transaction_type = 'PAYMENT' THEN ft.amount WHEN ft.transaction_type = 'REFUND' THEN -ft.amount ELSE 0 END)
                FROM financial_transactions ft
                WHERE ft.invoice_id = i.invoice_id AND ft.status = 'POSTED'
              ), 0.00) AS amount_paid
       FROM invoices i
       JOIN patients p ON p.patient_id = i.patient_id
       LEFT JOIN clinical_cases c ON c.case_id = i.case_id
       ${where}
       ORDER BY i.issued_date DESC, i.invoice_id DESC`,
      params
    );
    res.json({ invoices: rows });
  } catch (err) {
    next(err);
  }
});

const createInvoiceSchema = z.object({
  patientId: z.number().int().positive(),
  caseId: z.number().int().positive().optional().nullable(),
  totalAmount: z.number().positive(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  status: z.enum(['DRAFT', 'ISSUED']).default('ISSUED'),
});

router.post('/invoices', requireRoles(ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const input = createInvoiceSchema.parse(req.body);
    const created = await withTransaction(async (client) => {
      const seqRes = await client.query("SELECT nextval('seq_invoice_number') AS seq");
      const invoiceNumber = `INV-2026-${String(seqRes.rows[0].seq).padStart(4, '0')}`;

      const { rows } = await client.query(
        `INSERT INTO invoices (
           invoice_number, patient_id, case_id, total_amount, status, due_date, notes, issued_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8)
         RETURNING *`,
        [
          invoiceNumber,
          input.patientId,
          input.caseId || null,
          input.totalAmount,
          input.status,
          input.dueDate || null,
          input.notes || null,
          req.user.userId,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'INVOICE',
        entityId: rows[0].invoice_number,
        action: 'CREATE',
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });
    res.status(201).json({ invoice: created });
  } catch (err) {
    next(err);
  }
});

// Financial Transactions (Payments / Refunds / Adjustments)
router.get('/transactions', requireRoles(ROLES.FINANCE_ACCOUNTANT, ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];
    if (req.query.patientId) {
      params.push(Number(req.query.patientId));
      conditions.push(`ft.patient_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT ft.*, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              i.invoice_number, c.case_code
       FROM financial_transactions ft
       JOIN patients p ON p.patient_id = ft.patient_id
       LEFT JOIN invoices i ON i.invoice_id = ft.invoice_id
       LEFT JOIN clinical_cases c ON c.case_id = ft.case_id
       ${where}
       ORDER BY ft.transaction_date DESC, ft.transaction_id DESC`,
      params
    );
    res.json({ transactions: rows });
  } catch (err) {
    next(err);
  }
});

const createTxSchema = z.object({
  patientId: z.number().int().positive(),
  caseId: z.number().int().positive().optional().nullable(),
  invoiceId: z.number().int().positive().optional().nullable(),
  transactionType: z.enum(['PAYMENT', 'REFUND', 'ADJUSTMENT']),
  amount: z.number().positive(),
  paymentMethod: z.enum(['CASH', 'CARD', 'BANK_TRANSFER', 'INSURANCE', 'OTHER']).default('CARD'),
  referenceCode: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().optional().nullable(),
});

router.post('/transactions', requireRoles(ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const input = createTxSchema.parse(req.body);

    const created = await withTransaction(async (client) => {
      if (input.invoiceId) {
        const invRes = await client.query('SELECT * FROM invoices WHERE invoice_id = $1 FOR UPDATE', [input.invoiceId]);
        if (invRes.rows.length === 0) {
          throw notFound('Invoice not found');
        }
        const inv = invRes.rows[0];
        if (inv.status === 'VOID') {
          throw unprocessable('Cannot post a transaction against a VOID invoice');
        }

        const paidRes = await client.query(
          `SELECT COALESCE(SUM(CASE WHEN transaction_type = 'PAYMENT' THEN amount WHEN transaction_type = 'REFUND' THEN -amount ELSE 0 END), 0.00) AS net_paid
           FROM financial_transactions WHERE invoice_id = $1 AND status = 'POSTED'`,
          [input.invoiceId]
        );
        const currentPaid = Number(paidRes.rows[0].net_paid);
        if (input.transactionType === 'PAYMENT' && currentPaid + input.amount > Number(inv.total_amount) + 0.001) {
          throw badRequest(
            `Payment (€${input.amount.toFixed(2)}) exceeds remaining invoice balance (€${(Number(inv.total_amount) - currentPaid).toFixed(2)}).`
          );
        }
      }

      const { rows } = await client.query(
        `INSERT INTO financial_transactions (
           patient_id, case_id, invoice_id, transaction_type, amount,
           payment_method, status, reference_code, notes, created_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, 'POSTED', $7, $8, $9)
         RETURNING *`,
        [
          input.patientId,
          input.caseId || null,
          input.invoiceId || null,
          input.transactionType,
          input.amount,
          input.paymentMethod,
          input.referenceCode || null,
          input.notes || null,
          req.user.userId,
        ]
      );

      if (input.invoiceId) {
        const invRes = await client.query('SELECT total_amount FROM invoices WHERE invoice_id = $1', [input.invoiceId]);
        const totalAmt = Number(invRes.rows[0].total_amount);
        const paidRes = await client.query(
          `SELECT COALESCE(SUM(CASE WHEN transaction_type = 'PAYMENT' THEN amount WHEN transaction_type = 'REFUND' THEN -amount ELSE 0 END), 0.00) AS net_paid
           FROM financial_transactions WHERE invoice_id = $1 AND status = 'POSTED'`,
          [input.invoiceId]
        );
        const netPaid = Number(paidRes.rows[0].net_paid);
        const newInvStatus = netPaid >= totalAmt - 0.001 ? 'PAID' : (netPaid > 0 ? 'PARTIALLY_PAID' : 'ISSUED');
        await client.query('UPDATE invoices SET status = $2 WHERE invoice_id = $1', [input.invoiceId, newInvStatus]);
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'FINANCIAL_TRANSACTION',
        entityId: rows[0].transaction_id,
        action: 'CREATE',
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.status(201).json({ transaction: created });
  } catch (err) {
    next(err);
  }
});

// Case Audits
router.get('/audits', requireRoles(ROLES.FINANCE_ACCOUNTANT, ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ca.*, c.case_code, c.status AS case_status,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              sp.name AS specialty_name,
              su.full_name AS specialist_name,
              au.full_name AS audited_by_name
       FROM case_audits ca
       JOIN clinical_cases c ON c.case_id = ca.case_id
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialties sp ON sp.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = c.responsible_specialist_id
       JOIN users su ON su.user_id = s.user_id
       JOIN users au ON au.user_id = ca.audited_by_user_id
       ORDER BY ca.audited_at DESC`
    );
    res.json({ audits: rows });
  } catch (err) {
    next(err);
  }
});

const createAuditSchema = z.object({
  caseId: z.number().int().positive(),
  auditStatus: z.enum(['APPROVED', 'REVISION_REQUIRED', 'REJECTED']),
  auditNotes: z.string().trim().optional().nullable(),
});

router.post('/audits', requireRoles(ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const input = createAuditSchema.parse(req.body);
    const created = await withTransaction(async (client) => {
      const caseRes = await client.query('SELECT * FROM clinical_cases WHERE case_id = $1 FOR UPDATE', [input.caseId]);
      if (caseRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const c = caseRes.rows[0];
      if (!['COMPLETED', 'SUBMITTED_FOR_AUDIT'].includes(c.status)) {
        throw unprocessable(`Case ${c.case_code} is in status ${c.status}. Only COMPLETED or SUBMITTED_FOR_AUDIT cases can be audited.`);
      }

      const finRes = await client.query(
        'SELECT estimated_cost, actual_cost FROM v_case_financial_summary WHERE case_id = $1',
        [input.caseId]
      );
      const estimatedSnapshot = Number(finRes.rows[0]?.estimated_cost || 0);
      const actualSnapshot = Number(finRes.rows[0]?.actual_cost || 0);

      const seqRes = await client.query("SELECT nextval('seq_audit_code') AS seq");
      const auditCode = `AUD-${String(seqRes.rows[0].seq).padStart(3, '0')}`;

      const { rows } = await client.query(
        `INSERT INTO case_audits (
           audit_code, case_id, estimated_cost_snapshot, actual_cost_snapshot,
           audit_status, audited_by_user_id, audit_notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          auditCode,
          input.caseId,
          estimatedSnapshot,
          actualSnapshot,
          input.auditStatus,
          req.user.userId,
          input.auditNotes || null,
        ]
      );

      const nextCaseStatus = input.auditStatus === 'APPROVED'
        ? 'AUDITED'
        : (input.auditStatus === 'REVISION_REQUIRED' ? 'IN_PROGRESS' : c.status);

      if (nextCaseStatus !== c.status) {
        await client.query(
          'UPDATE clinical_cases SET status = $2, version = version + 1 WHERE case_id = $1',
          [input.caseId, nextCaseStatus]
        );
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'CASE_AUDIT',
        entityId: auditCode,
        action: input.auditStatus === 'APPROVED' ? 'APPROVE' : 'REJECT',
        previousValue: { case_status: c.status },
        newValue: { ...rows[0], next_case_status: nextCaseStatus },
        reason: input.auditNotes || null,
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.status(201).json({ audit: created });
  } catch (err) {
    next(err);
  }
});

// Payment Rules
router.get('/payment-rules', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];
    if (isSpecialistRole(req.user.roleCode) && req.user.specialistId) {
      params.push(req.user.specialistId, req.user.specialtyId);
      conditions.push(`(pr.specialist_id = $1 OR (pr.specialist_id IS NULL AND pr.specialty_id = $2))`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT pr.*,
              sp.name AS specialty_name,
              u.full_name AS specialist_name
       FROM payment_rules pr
       LEFT JOIN specialties sp ON sp.specialty_id = pr.specialty_id
       LEFT JOIN specialists s ON s.specialist_id = pr.specialist_id
       LEFT JOIN users u ON u.user_id = s.user_id
       ${where}
       ORDER BY pr.is_active DESC, pr.effective_from DESC, pr.payment_rule_id DESC`,
      params
    );
    res.json({ paymentRules: rows });
  } catch (err) {
    next(err);
  }
});

const createPaymentRuleSchema = z.object({
  specialistId: z.number().int().positive().optional().nullable(),
  specialtyId: z.number().int().positive().optional().nullable(),
  calculationType: z.enum(['PERCENTAGE_OF_ACTUAL_COST', 'FIXED_FEE_PER_CASE', 'FIXED_FEE_PER_PROCEDURE']),
  ratePercentage: z.number().min(0).max(100).optional().nullable(),
  fixedAmount: z.number().nonnegative().optional().nullable(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

router.post('/payment-rules', requireRoles(ROLES.SYSTEM_ADMIN, ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const input = createPaymentRuleSchema.parse(req.body);
    if (!input.specialistId && !input.specialtyId) {
      throw badRequest('Either specialistId or specialtyId must be provided');
    }
    if (input.calculationType === 'PERCENTAGE_OF_ACTUAL_COST' && (input.ratePercentage === null || input.ratePercentage === undefined)) {
      throw badRequest('ratePercentage is required for PERCENTAGE_OF_ACTUAL_COST');
    }
    if (input.calculationType !== 'PERCENTAGE_OF_ACTUAL_COST' && (input.fixedAmount === null || input.fixedAmount === undefined)) {
      throw badRequest('fixedAmount is required for fixed-fee payment rules');
    }

    const created = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO payment_rules (
           specialist_id, specialty_id, calculation_type, rate_percentage, fixed_amount,
           effective_from, effective_to, is_active, created_by_user_id
         ) VALUES (
           $1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE), $7::date, TRUE, $8
         )
         RETURNING *`,
        [
          input.specialistId || null,
          input.specialtyId || null,
          input.calculationType,
          input.calculationType === 'PERCENTAGE_OF_ACTUAL_COST' ? input.ratePercentage : null,
          input.calculationType !== 'PERCENTAGE_OF_ACTUAL_COST' ? input.fixedAmount : null,
          input.effectiveFrom || null,
          input.effectiveTo || null,
          req.user.userId,
        ]
      );
      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'PAYMENT_RULE',
        entityId: rows[0].payment_rule_id,
        action: 'CREATE',
        newValue: rows[0],
        ipAddress: req.ip,
      });
      return rows[0];
    });
    res.status(201).json({ paymentRule: created });
  } catch (err) {
    next(err);
  }
});

// Specialist Payments
router.get('/specialist-payments', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];
    if (isSpecialistRole(req.user.roleCode)) {
      params.push(req.user.specialistId);
      conditions.push(`spay.specialist_id = $${params.length}`);
    } else if (![ROLES.FINANCE_ACCOUNTANT, ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN].includes(req.user.roleCode)) {
      await logAccessDenied(req, 'SPECIALIST_PAYMENT', 'LIST', 'Unauthorized payment listing');
      throw forbidden('Unauthorized to view specialist payments');
    }
    if (req.query.specialistId && !isSpecialistRole(req.user.roleCode)) {
      params.push(Number(req.query.specialistId));
      conditions.push(`spay.specialist_id = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT spay.*,
              c.case_code, p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              spec.name AS specialty_name,
              u.full_name AS specialist_name,
              ca.audit_code, ca.audit_status
       FROM specialist_payments spay
       JOIN clinical_cases c ON c.case_id = spay.case_id
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialties spec ON spec.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = spay.specialist_id
       JOIN users u ON u.user_id = s.user_id
       JOIN case_audits ca ON ca.case_audit_id = spay.case_audit_id
       ${where}
       ORDER BY spay.calculated_at DESC`,
      params
    );
    res.json({ specialistPayments: rows });
  } catch (err) {
    next(err);
  }
});

const calcPaymentSchema = z.object({
  caseId: z.number().int().positive(),
  notes: z.string().trim().optional().nullable(),
});

router.post('/specialist-payments/calculate', requireRoles(ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const input = calcPaymentSchema.parse(req.body);

    const payment = await withTransaction(async (client) => {
      const caseRes = await client.query('SELECT * FROM clinical_cases WHERE case_id = $1', [input.caseId]);
      if (caseRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const c = caseRes.rows[0];

      if (!['COMPLETED', 'AUDITED', 'CLOSED'].includes(c.status)) {
        throw unprocessable(
          `Case ${c.case_code} has status ${c.status}. Specialist payment requires a COMPLETED/AUDITED case.`
        );
      }

      // Check for APPROVED CaseAudit (BR-10)
      const auditRes = await client.query(
        `SELECT * FROM case_audits
         WHERE case_id = $1 AND audit_status = 'APPROVED'
         ORDER BY audited_at DESC LIMIT 1`,
        [input.caseId]
      );
      if (auditRes.rows.length === 0) {
        throw unprocessable(
          `Case ${c.case_code} does not have an APPROVED financial audit. Complete and approve the case audit first.`
        );
      }
      const audit = auditRes.rows[0];

      // Prevent duplicate active payment
      const existingPay = await client.query(
        `SELECT payment_code FROM specialist_payments
         WHERE case_id = $1 AND specialist_id = $2 AND status <> 'CANCELLED'`,
        [input.caseId, c.responsible_specialist_id]
      );
      if (existingPay.rows.length > 0) {
        throw conflict(
          `An active specialist payment (${existingPay.rows[0].payment_code}) already exists for case ${c.case_code}.`
        );
      }

      // Eligible actual cost
      const costRes = await client.query(
        `SELECT COALESCE(SUM(actual_amount), 0.00) AS eligible_amount
         FROM case_actual_costs
         WHERE case_id = $1 AND is_eligible_for_remuneration = TRUE`,
        [input.caseId]
      );
      const eligibleAmount = Number(costRes.rows[0].eligible_amount || 0);

      // Procedure count for FIXED_FEE_PER_PROCEDURE rules
      const procRes = await client.query(
        `SELECT GREATEST(
           COALESCE((
             SELECT SUM(tpi.session_count)
             FROM treatment_plans tp
             JOIN treatment_plan_items tpi ON tpi.plan_id = tp.plan_id
             WHERE tp.case_id = $1 AND tp.approval_status = 'APPROVED'
           ), 0),
           COALESCE((
             SELECT COUNT(*) FROM clinical_records WHERE case_id = $1
           ), 0),
           1
         )::int AS proc_count`,
        [input.caseId]
      );
      const procCount = Math.max(1, Number(procRes.rows[0]?.proc_count || 1));

      const effectiveDate = c.completed_date || new Date().toISOString().slice(0, 10);

      // Resolve effective payment rule: specialist override first, then specialty default
      const ruleRes = await client.query(
        `SELECT *
         FROM payment_rules
         WHERE is_active = TRUE
           AND effective_from <= $3::date
           AND (effective_to IS NULL OR effective_to >= $3::date)
           AND (specialist_id = $1 OR (specialist_id IS NULL AND specialty_id = $2))
         ORDER BY (CASE WHEN specialist_id IS NOT NULL THEN 0 ELSE 1 END), effective_from DESC, payment_rule_id DESC
         LIMIT 1`,
        [c.responsible_specialist_id, c.specialty_id, effectiveDate]
      );

      if (ruleRes.rows.length === 0) {
        throw unprocessable('No active payment rule configured for this specialist or specialty.');
      }
      const rule = ruleRes.rows[0];

      let appliedRate = 0;
      let calculatedAmount = 0;

      if (rule.calculation_type === 'PERCENTAGE_OF_ACTUAL_COST') {
        appliedRate = Number(rule.rate_percentage);
        calculatedAmount = Math.round(eligibleAmount * (appliedRate / 100) * 100) / 100;
      } else if (rule.calculation_type === 'FIXED_FEE_PER_CASE') {
        appliedRate = Number(rule.fixed_amount);
        calculatedAmount = appliedRate;
      } else if (rule.calculation_type === 'FIXED_FEE_PER_PROCEDURE') {
        appliedRate = Number(rule.fixed_amount);
        calculatedAmount = Math.round(appliedRate * procCount * 100) / 100;
      }

      const seqRes = await client.query("SELECT nextval('seq_payment_code') AS seq");
      const paymentCode = `PAY-${String(seqRes.rows[0].seq).padStart(3, '0')}`;

      const { rows } = await client.query(
        `INSERT INTO specialist_payments (
           payment_code, specialist_id, case_id, case_audit_id, payment_rule_id,
           eligible_amount, calculation_basis, applied_rate, calculated_amount,
           status, calculated_by_user_id, notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'CALCULATED', $10, $11)
         RETURNING *`,
        [
          paymentCode,
          c.responsible_specialist_id,
          input.caseId,
          audit.case_audit_id,
          rule.payment_rule_id,
          eligibleAmount,
          rule.calculation_type,
          appliedRate,
          calculatedAmount,
          req.user.userId,
          input.notes || null,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'SPECIALIST_PAYMENT',
        entityId: paymentCode,
        action: 'CALCULATE_PAYMENT',
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.status(201).json({ specialistPayment: payment });
  } catch (err) {
    next(err);
  }
});

router.patch('/specialist-payments/:id/approve', requireRoles(ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const paymentId = Number(req.params.id);
    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query('SELECT * FROM specialist_payments WHERE payment_id = $1 FOR UPDATE', [paymentId]);
      if (prevRes.rows.length === 0) throw notFound('Specialist payment not found');
      const prev = prevRes.rows[0];
      if (prev.status !== 'CALCULATED') {
        throw unprocessable(`Payment ${prev.payment_code} is in status ${prev.status}, expected CALCULATED.`);
      }
      const { rows } = await client.query(
        `UPDATE specialist_payments
         SET status = 'APPROVED', approved_by_user_id = $2, approved_at = now()
         WHERE payment_id = $1
         RETURNING *`,
        [paymentId, req.user.userId]
      );
      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'SPECIALIST_PAYMENT',
        entityId: prev.payment_code,
        action: 'APPROVE',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });
      return rows[0];
    });
    res.json({ specialistPayment: updated });
  } catch (err) {
    next(err);
  }
});

router.patch('/specialist-payments/:id/mark-paid', requireRoles(ROLES.FINANCE_ACCOUNTANT), async (req, res, next) => {
  try {
    const paymentId = Number(req.params.id);
    const paymentReference = req.body?.paymentReference ? String(req.body.paymentReference).trim() : '';
    if (!paymentReference) {
      throw badRequest('paymentReference is required when recording external payment settlement');
    }
    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query('SELECT * FROM specialist_payments WHERE payment_id = $1 FOR UPDATE', [paymentId]);
      if (prevRes.rows.length === 0) throw notFound('Specialist payment not found');
      const prev = prevRes.rows[0];
      if (prev.status !== 'APPROVED') {
        throw unprocessable(`Payment ${prev.payment_code} must be APPROVED before marking RECORDED_PAID.`);
      }
      const { rows } = await client.query(
        `UPDATE specialist_payments
         SET status = 'RECORDED_PAID', payment_reference = $2
         WHERE payment_id = $1
         RETURNING *`,
        [paymentId, paymentReference]
      );
      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'SPECIALIST_PAYMENT',
        entityId: prev.payment_code,
        action: 'UPDATE',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });
      return rows[0];
    });
    res.json({ specialistPayment: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
