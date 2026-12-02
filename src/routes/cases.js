import Ajv from 'ajv';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs/promises';
import multer from 'multer';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, isSpecialistRole, logAccessDenied, requireRoles } from '../middleware/rbac.js';
import { evaluateBudgetStatus } from '../services/budgetService.js';
import { assertValidActiveLock } from '../services/lockService.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, forbidden, notFound, unprocessable } from '../utils/errors.js';

const router = express.Router();
const ajv = new Ajv({ allErrors: true, coerceTypes: true });

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(badRequest(`Unsupported attachment MIME type: ${file.mimetype}`));
    } else {
      cb(null, true);
    }
  },
});

function extractLockToken(req) {
  return req.headers['x-lock-token'] || req.body?.lock_token || req.body?.lockToken || null;
}

function assertCaseSpecialistOwnership(req, caseRow) {
  if (!isSpecialistRole(req.user.roleCode)) {
    return false;
  }
  if (Number(caseRow.specialty_id) !== Number(req.user.specialtyId)) {
    return false;
  }
  return Number(caseRow.responsible_specialist_id) === Number(req.user.specialistId);
}

router.use(authenticate);

// List cases (role-aware)
router.get('/', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];

    if (req.query.patientId) {
      params.push(Number(req.query.patientId));
      conditions.push(`c.patient_id = $${params.length}`);
    }
    if (req.query.specialtyId) {
      params.push(Number(req.query.specialtyId));
      conditions.push(`c.specialty_id = $${params.length}`);
    }
    if (req.query.status) {
      params.push(String(req.query.status));
      conditions.push(`c.status = $${params.length}`);
    }
    if (isSpecialistRole(req.user.roleCode) && req.query.scope === 'mine') {
      params.push(req.user.specialistId);
      conditions.push(`c.responsible_specialist_id = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT c.case_id, c.case_code, c.patient_id, c.specialty_id, c.responsible_specialist_id,
              c.primary_diagnosis, c.status, c.opened_date, c.completed_date, c.version,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              sp.code AS specialty_code, sp.name AS specialty_name,
              u.full_name AS specialist_name,
              vfs.estimated_cost, vfs.actual_cost, vfs.cost_variance, vfs.approved_case_budget, vfs.total_invoiced
       FROM clinical_cases c
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialties sp ON sp.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = s.user_id
       LEFT JOIN v_case_financial_summary vfs ON vfs.case_id = c.case_id
       ${where}
       ORDER BY c.opened_date DESC, c.case_id DESC`,
      params
    );

    const projected = rows.map((r) => {
      const ownSpecialty = isSpecialistRole(req.user.roleCode) && Number(r.specialty_id) === Number(req.user.specialtyId);
      return {
        ...r,
        primary_diagnosis: ownSpecialty ? r.primary_diagnosis : null,
        clinical_access: ownSpecialty ? 'FULL_OWN_SPECIALTY' : 'METADATA_ONLY',
      };
    });

    res.json({ cases: projected });
  } catch (err) {
    next(err);
  }
});

// Create clinical case (Specialist only, must hold active patient RecordLock)
const createCaseSchema = z.object({
  patientId: z.number().int().positive(),
  primaryDiagnosis: z.string().trim().min(2).max(1000),
  openedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

router.post('/', async (req, res, next) => {
  try {
    if (!isSpecialistRole(req.user.roleCode) || !req.user.specialistId) {
      await logAccessDenied(req, 'CLINICAL_CASE', 'NEW', 'Only specialists may create clinical cases');
      throw forbidden('Only specialists can create clinical cases for their specialty.');
    }

    const input = createCaseSchema.parse(req.body);
    const lockToken = extractLockToken(req);

    const created = await withTransaction(async (client) => {
      await assertValidActiveLock(client, {
        patientId: input.patientId,
        userId: req.user.userId,
        lockToken,
      });

      const spRes = await client.query(
        'SELECT specialty_id, case_code_prefix, name FROM specialties WHERE specialty_id = $1',
        [req.user.specialtyId]
      );
      if (spRes.rows.length === 0) {
        throw notFound('Specialist specialty not found');
      }
      const prefix = spRes.rows[0].case_code_prefix;

      const countRes = await client.query(
        'SELECT COUNT(*)::int AS cnt FROM clinical_cases WHERE specialty_id = $1',
        [req.user.specialtyId]
      );
      let nextNum = Number(countRes.rows[0].cnt) + 1;
      let caseCode = `${prefix}-${String(nextNum).padStart(3, '0')}`;
      while (true) {
        const dup = await client.query('SELECT 1 FROM clinical_cases WHERE case_code = $1', [caseCode]);
        if (dup.rows.length === 0) break;
        nextNum += 1;
        caseCode = `${prefix}-${String(nextNum).padStart(3, '0')}`;
      }

      const { rows } = await client.query(
        `INSERT INTO clinical_cases (
           case_code, patient_id, specialty_id, responsible_specialist_id,
           primary_diagnosis, status, opened_date
         ) VALUES ($1, $2, $3, $4, $5, 'OPEN', COALESCE($6::date, CURRENT_DATE))
         RETURNING *`,
        [
          caseCode,
          input.patientId,
          req.user.specialtyId,
          req.user.specialistId,
          input.primaryDiagnosis,
          input.openedDate || null,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'CLINICAL_CASE',
        entityId: rows[0].case_code,
        action: 'CREATE',
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.status(201).json({ clinicalCase: created });
  } catch (err) {
    next(err);
  }
});

// Get single case with role-aware clinical vs financial projection
router.get('/:id', async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const { rows } = await pool.query(
      `SELECT c.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              sp.code AS specialty_code, sp.name AS specialty_name, sp.clinical_template_schema,
              u.full_name AS specialist_name,
              vfs.estimated_cost, vfs.actual_cost, vfs.cost_variance, vfs.eligible_actual_cost,
              vfs.approved_case_budget, vfs.total_invoiced
       FROM clinical_cases c
       JOIN patients p ON p.patient_id = c.patient_id
       JOIN specialties sp ON sp.specialty_id = c.specialty_id
       JOIN specialists s ON s.specialist_id = c.responsible_specialist_id
       JOIN users u ON u.user_id = s.user_id
       LEFT JOIN v_case_financial_summary vfs ON vfs.case_id = c.case_id
       WHERE c.case_id = $1`,
      [caseId]
    );

    if (rows.length === 0) {
      throw notFound('Clinical case not found');
    }

    const c = rows[0];
    const role = req.user.roleCode;
    const isOwnSpecialtySpecialist =
      isSpecialistRole(role) && Number(c.specialty_id) === Number(req.user.specialtyId);

    const canViewClinical = isOwnSpecialtySpecialist;
    const canViewFinancialDetails =
      isOwnSpecialtySpecialist ||
      role === ROLES.FINANCE_ACCOUNTANT ||
      role === ROLES.ADMIN_RECEPTIONIST ||
      role === ROLES.SYSTEM_ADMIN;

    let clinicalRecords = [];
    let attachments = [];
    if (canViewClinical) {
      const recRes = await pool.query(
        `SELECT cr.*,
                d.affected_teeth_fdi, d.treatment_type AS dental_treatment_type,
                d.odontogram_annotations, d.radiograph_findings, d.periodontal_notes,
                pod.affected_area, pod.treatment_type AS podiatry_treatment_type,
                pod.gait_assessment, pod.pressure_distribution, pod.mobility_assessment,
                pod.skin_assessment, pod.nail_assessment, pod.foot_diagram_annotations
         FROM clinical_records cr
         LEFT JOIN dental_clinical_details d ON d.record_id = cr.record_id
         LEFT JOIN podiatry_clinical_details pod ON pod.record_id = cr.record_id
         WHERE cr.case_id = $1
         ORDER BY cr.visit_date DESC, cr.record_id DESC`,
        [caseId]
      );
      clinicalRecords = recRes.rows;

      const attRes = await pool.query(
        `SELECT a.attachment_id, a.case_id, a.clinical_record_id, a.category, a.file_name,
                a.mime_type, a.file_size_bytes, a.sha256_checksum, a.description, a.uploaded_at,
                u.full_name AS uploaded_by_name
         FROM attachments a
         JOIN users u ON u.user_id = a.uploaded_by_user_id
         WHERE a.case_id = $1
         ORDER BY a.uploaded_at DESC`,
        [caseId]
      );
      attachments = attRes.rows;
    } else if (role === ROLES.SYSTEM_ADMIN) {
      // System Admin sees attachment metadata only, not clinical notes
      const attMeta = await pool.query(
        `SELECT attachment_id, category, file_name, mime_type, file_size_bytes, uploaded_at
         FROM attachments WHERE case_id = $1 ORDER BY uploaded_at DESC`,
        [caseId]
      );
      attachments = attMeta.rows;
    }

    let treatmentPlans = [];
    let actualCosts = [];
    let audits = [];
    let specialistPayments = [];
    if (canViewFinancialDetails) {
      const tpRes = await pool.query(
        `SELECT tp.*,
                COALESCE((
                  SELECT json_agg(tpi ORDER BY tpi.item_id)
                  FROM treatment_plan_items tpi WHERE tpi.plan_id = tp.plan_id
                ), '[]'::json) AS items
         FROM treatment_plans tp
         WHERE tp.case_id = $1
         ORDER BY tp.created_at DESC`,
        [caseId]
      );
      treatmentPlans = tpRes.rows;

      const acRes = await pool.query(
        `SELECT ac.*, u.full_name AS recorded_by_name
         FROM case_actual_costs ac
         JOIN users u ON u.user_id = ac.recorded_by_user_id
         WHERE ac.case_id = $1
         ORDER BY ac.service_date DESC, ac.actual_cost_id DESC`,
        [caseId]
      );
      actualCosts = acRes.rows;

      const audRes = await pool.query(
        `SELECT ca.*, u.full_name AS audited_by_name
         FROM case_audits ca
         JOIN users u ON u.user_id = ca.audited_by_user_id
         WHERE ca.case_id = $1
         ORDER BY ca.audited_at DESC`,
        [caseId]
      );
      audits = audRes.rows;

      const spPayRes = await pool.query(
        `SELECT sp.*, u.full_name AS specialist_name
         FROM specialist_payments sp
         JOIN specialists s ON s.specialist_id = sp.specialist_id
         JOIN users u ON u.user_id = s.user_id
         WHERE sp.case_id = $1
         ORDER BY sp.calculated_at DESC`,
        [caseId]
      );
      specialistPayments = spPayRes.rows;
    }

    res.json({
      clinicalCase: {
        ...c,
        primary_diagnosis: canViewClinical ? c.primary_diagnosis : null,
        clinical_access: canViewClinical ? 'FULL_OWN_SPECIALTY' : 'METADATA_ONLY',
      },
      clinicalRecords,
      attachments,
      treatmentPlans,
      actualCosts,
      audits,
      specialistPayments,
    });
  } catch (err) {
    next(err);
  }
});

// Update case metadata / status (Specialist owning case + active lock + version)
const updateCaseSchema = z.object({
  version: z.number().int().min(1),
  primaryDiagnosis: z.string().trim().min(2).max(1000).optional(),
  status: z.enum([
    'OPEN',
    'IN_PROGRESS',
    'COMPLETED',
    'SUBMITTED_FOR_AUDIT',
    'CLOSED',
    'CANCELLED',
  ]).optional(),
  completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

router.patch('/:id', async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const input = updateCaseSchema.parse(req.body);
    const lockToken = extractLockToken(req);

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query('SELECT * FROM clinical_cases WHERE case_id = $1 FOR UPDATE', [caseId]);
      if (prevRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const prev = prevRes.rows[0];

      if (!assertCaseSpecialistOwnership(req, prev)) {
        await logAccessDenied(req, 'CLINICAL_CASE', prev.case_code, 'Only the responsible specialist in the matching specialty can modify this case');
        throw forbidden('Only the responsible specialist in this specialty can modify this case.');
      }

      await assertValidActiveLock(client, {
        patientId: prev.patient_id,
        userId: req.user.userId,
        lockToken,
      });

      if (Number(prev.version) !== input.version) {
        throw conflict(
          `Version conflict on case ${prev.case_code}: expected ${prev.version}, got ${input.version}.`,
          { currentVersion: prev.version },
          'VERSION_CONFLICT'
        );
      }

      if (prev.status === 'AUDITED' && input.status && input.status !== 'CLOSED' && input.status !== 'AUDITED') {
        throw unprocessable('An audited case can only transition to CLOSED.');
      }

      const nextStatus = input.status ?? prev.status;
      let nextCompletedDate = input.completedDate !== undefined ? input.completedDate : prev.completed_date;
      if ((nextStatus === 'COMPLETED' || nextStatus === 'SUBMITTED_FOR_AUDIT') && !nextCompletedDate) {
        nextCompletedDate = new Date().toISOString().slice(0, 10);
      }

      const { rows } = await client.query(
        `UPDATE clinical_cases
         SET primary_diagnosis = $2,
             status = $3,
             completed_date = $4,
             version = version + 1
         WHERE case_id = $1 AND version = $5
         RETURNING *`,
        [
          caseId,
          input.primaryDiagnosis ?? prev.primary_diagnosis,
          nextStatus,
          nextCompletedDate,
          input.version,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'CLINICAL_CASE',
        entityId: prev.case_code,
        action: nextStatus !== prev.status ? 'STATUS_CHANGE' : 'UPDATE',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ clinicalCase: updated });
  } catch (err) {
    next(err);
  }
});

// Create specialty clinical record on case
const clinicalRecordBodySchema = z.object({
  visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  clinicalObservations: z.string().trim().min(1),
  doctorNotes: z.string().trim().optional().nullable(),
  dentalDetails: z.object({
    affectedTeethFdi: z.array(z.string().trim().min(1)).min(1),
    treatmentType: z.string().trim().min(1).max(120),
    odontogramAnnotations: z.record(z.any()).default({}),
    radiographFindings: z.string().trim().optional().nullable(),
    periodontalNotes: z.string().trim().optional().nullable(),
  }).optional(),
  podiatryDetails: z.object({
    affectedArea: z.enum(['LEFT_FOOT', 'RIGHT_FOOT', 'BILATERAL', 'ANKLE', 'OTHER']),
    treatmentType: z.string().trim().min(1).max(120),
    gaitAssessment: z.string().trim().optional().nullable(),
    pressureDistribution: z.string().trim().optional().nullable(),
    mobilityAssessment: z.string().trim().optional().nullable(),
    skinAssessment: z.string().trim().optional().nullable(),
    nailAssessment: z.string().trim().optional().nullable(),
    footDiagramAnnotations: z.record(z.any()).default({}),
  }).optional(),
  specialtyData: z.record(z.any()).optional(),
});

router.post('/:id/records', async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const input = clinicalRecordBodySchema.parse(req.body);
    const lockToken = extractLockToken(req);

    const created = await withTransaction(async (client) => {
      const caseRes = await client.query(
        `SELECT c.*, sp.code AS specialty_code, sp.clinical_template_schema
         FROM clinical_cases c
         JOIN specialties sp ON sp.specialty_id = c.specialty_id
         WHERE c.case_id = $1`,
        [caseId]
      );
      if (caseRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const c = caseRes.rows[0];

      if (!assertCaseSpecialistOwnership(req, c)) {
        await logAccessDenied(req, 'CLINICAL_RECORD', c.case_code, 'Cross-specialty or unauthorized clinical record write');
        throw forbidden('Only the assigned specialist of the matching specialty can document clinical records for this case.');
      }

      await assertValidActiveLock(client, {
        patientId: c.patient_id,
        userId: req.user.userId,
        lockToken,
      });

      let specialtyData = input.specialtyData || {};

      if (c.specialty_code === 'DENTISTRY') {
        if (!input.dentalDetails) {
          throw badRequest('dentalDetails is required for Dentistry cases');
        }
        specialtyData = {
          affected_teeth_fdi: input.dentalDetails.affectedTeethFdi,
          treatment_type: input.dentalDetails.treatmentType,
          odontogram_annotations: input.dentalDetails.odontogramAnnotations || {},
          radiograph_findings: input.dentalDetails.radiographFindings || '',
          periodontal_notes: input.dentalDetails.periodontalNotes || '',
        };
      } else if (c.specialty_code === 'PODIATRY') {
        if (!input.podiatryDetails) {
          throw badRequest('podiatryDetails is required for Podiatry cases');
        }
        specialtyData = {
          affected_area: input.podiatryDetails.affectedArea,
          treatment_type: input.podiatryDetails.treatmentType,
          gait_assessment: input.podiatryDetails.gaitAssessment || '',
          pressure_distribution: input.podiatryDetails.pressureDistribution || '',
          mobility_assessment: input.podiatryDetails.mobilityAssessment || '',
          skin_assessment: input.podiatryDetails.skinAssessment || '',
          nail_assessment: input.podiatryDetails.nailAssessment || '',
          foot_diagram_annotations: input.podiatryDetails.footDiagramAnnotations || {},
        };
      } else if (c.clinical_template_schema && Object.keys(c.clinical_template_schema).length > 0) {
        const validate = ajv.compile(c.clinical_template_schema);
        const valid = validate(specialtyData);
        if (!valid) {
          throw badRequest('Specialty clinical form validation failed', validate.errors);
        }
      }

      const recRes = await client.query(
        `INSERT INTO clinical_records (
           case_id, author_specialist_id, visit_date, clinical_observations, doctor_notes, specialty_data
         ) VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5, $6::jsonb)
         RETURNING *`,
        [
          caseId,
          req.user.specialistId,
          input.visitDate || null,
          input.clinicalObservations,
          input.doctorNotes || null,
          JSON.stringify(specialtyData),
        ]
      );
      const record = recRes.rows[0];

      if (c.specialty_code === 'DENTISTRY') {
        await client.query(
          `INSERT INTO dental_clinical_details (
             record_id, affected_teeth_fdi, treatment_type, odontogram_annotations, radiograph_findings, periodontal_notes
           ) VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
          [
            record.record_id,
            input.dentalDetails.affectedTeethFdi,
            input.dentalDetails.treatmentType,
            JSON.stringify(input.dentalDetails.odontogramAnnotations || {}),
            input.dentalDetails.radiographFindings || null,
            input.dentalDetails.periodontalNotes || null,
          ]
        );
      } else if (c.specialty_code === 'PODIATRY') {
        await client.query(
          `INSERT INTO podiatry_clinical_details (
             record_id, affected_area, treatment_type, gait_assessment, pressure_distribution,
             mobility_assessment, skin_assessment, nail_assessment, foot_diagram_annotations
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
          [
            record.record_id,
            input.podiatryDetails.affectedArea,
            input.podiatryDetails.treatmentType,
            input.podiatryDetails.gaitAssessment || null,
            input.podiatryDetails.pressureDistribution || null,
            input.podiatryDetails.mobilityAssessment || null,
            input.podiatryDetails.skinAssessment || null,
            input.podiatryDetails.nailAssessment || null,
            JSON.stringify(input.podiatryDetails.footDiagramAnnotations || {}),
          ]
        );
      }

      if (c.status === 'OPEN') {
        await client.query("UPDATE clinical_cases SET status = 'IN_PROGRESS', version = version + 1 WHERE case_id = $1", [caseId]);
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'CLINICAL_RECORD',
        entityId: record.record_id,
        action: 'CREATE',
        newValue: { case_code: c.case_code, record_id: record.record_id, specialty_code: c.specialty_code },
        ipAddress: req.ip,
      });

      return record;
    });

    res.status(201).json({ clinicalRecord: created });
  } catch (err) {
    next(err);
  }
});

// Create treatment plan & cost estimate (triggers budget overrun warning check)
const createTreatmentPlanSchema = z.object({
  summary: z.string().trim().min(2),
  plannedSessions: z.number().int().min(1).default(1),
  estimatedCost: z.number().nonnegative().optional(),
  items: z.array(z.object({
    procedureName: z.string().trim().min(1).max(200),
    sessionCount: z.number().int().min(1).default(1),
    unitEstimatedCost: z.number().nonnegative(),
  })).optional(),
});

router.post('/:id/treatment-plans', async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const input = createTreatmentPlanSchema.parse(req.body);
    const lockToken = extractLockToken(req);

    const result = await withTransaction(async (client) => {
      const caseRes = await client.query('SELECT * FROM clinical_cases WHERE case_id = $1', [caseId]);
      if (caseRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const c = caseRes.rows[0];

      if (!assertCaseSpecialistOwnership(req, c)) {
        await logAccessDenied(req, 'TREATMENT_PLAN', c.case_code, 'Unauthorized treatment plan creation');
        throw forbidden('Only the responsible specialist can create treatment plans for this case.');
      }

      await assertValidActiveLock(client, {
        patientId: c.patient_id,
        userId: req.user.userId,
        lockToken,
      });

      const computedFromItems = (input.items || []).reduce(
        (sum, item) => sum + item.sessionCount * item.unitEstimatedCost,
        0
      );
      const estimatedCost = input.estimatedCost !== undefined ? input.estimatedCost : computedFromItems;

      const budgetCheck = await evaluateBudgetStatus(client, {
        patientId: c.patient_id,
        caseId,
        additionalEstimate: estimatedCost,
      });

      const planRes = await client.query(
        `INSERT INTO treatment_plans (
           case_id, summary, planned_sessions, estimated_cost, approval_status,
           budget_overrun_flagged, created_by_user_id
         ) VALUES ($1, $2, $3, $4, 'PROPOSED', $5, $6)
         RETURNING *`,
        [caseId, input.summary, input.plannedSessions, estimatedCost, budgetCheck.overrun, req.user.userId]
      );
      const plan = planRes.rows[0];

      for (const item of input.items || []) {
        await client.query(
          `INSERT INTO treatment_plan_items (plan_id, procedure_name, session_count, unit_estimated_cost)
           VALUES ($1, $2, $3, $4)`,
          [plan.plan_id, item.procedureName, item.sessionCount, item.unitEstimatedCost]
        );
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'TREATMENT_PLAN',
        entityId: plan.plan_id,
        action: 'CREATE',
        newValue: { ...plan, budgetWarnings: budgetCheck.warnings },
        reason: budgetCheck.overrun ? 'Budget overrun warning triggered on estimate' : null,
        ipAddress: req.ip,
      });

      return { plan, budgetCheck };
    });

    res.status(201).json({
      treatmentPlan: result.plan,
      budgetWarning: result.budgetCheck.overrun ? result.budgetCheck : null,
    });
  } catch (err) {
    next(err);
  }
});

// Approve or reject treatment plan (Finance or Admin; over-budget requires overrideBudget=true by Finance/SysAdmin)
router.patch('/:id/treatment-plans/:planId/approve', requireRoles(ROLES.FINANCE_ACCOUNTANT, ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const planId = Number(req.params.planId);
    const { approvalStatus = 'APPROVED', overrideBudget = false } = req.body || {};

    if (!['APPROVED', 'REJECTED'].includes(approvalStatus)) {
      throw badRequest('approvalStatus must be APPROVED or REJECTED');
    }

    const updated = await withTransaction(async (client) => {
      const planRes = await client.query(
        `SELECT tp.*, c.patient_id, c.case_code
         FROM treatment_plans tp
         JOIN clinical_cases c ON c.case_id = tp.case_id
         WHERE tp.plan_id = $1 AND tp.case_id = $2 FOR UPDATE`,
        [planId, caseId]
      );
      if (planRes.rows.length === 0) {
        throw notFound('Treatment plan not found');
      }
      const plan = planRes.rows[0];

      if (approvalStatus === 'APPROVED') {
        const budgetCheck = await evaluateBudgetStatus(client, {
          patientId: plan.patient_id,
          caseId,
        });
        if (budgetCheck.overrun && !overrideBudget) {
          throw unprocessable(
            'Treatment plan exceeds approved budget. Confirm budget override or increase patient/case budget first.',
            { budgetCheck }
          );
        }
        if (budgetCheck.overrun && req.user.roleCode === ROLES.ADMIN_RECEPTIONIST) {
          throw forbidden('Only Finance/Accountant or System Admin can approve an over-budget treatment plan.');
        }
      }

      const { rows } = await client.query(
        `UPDATE treatment_plans
         SET approval_status = $2,
             approved_by_user_id = $3,
             approved_at = now(),
             version = version + 1
         WHERE plan_id = $1
         RETURNING *`,
        [planId, approvalStatus, req.user.userId]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'TREATMENT_PLAN',
        entityId: planId,
        action: approvalStatus === 'APPROVED' ? 'APPROVE' : 'REJECT',
        previousValue: plan,
        newValue: rows[0],
        reason: overrideBudget ? 'Approved with explicit budget override' : null,
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ treatmentPlan: updated });
  } catch (err) {
    next(err);
  }
});

// Record actual costs on a case (separate from estimates; freezes once SUBMITTED_FOR_AUDIT/AUDITED)
const actualCostSchema = z.object({
  planId: z.number().int().positive().optional().nullable(),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  description: z.string().trim().min(2),
  actualAmount: z.number().nonnegative(),
  varianceReason: z.string().trim().optional().nullable(),
  isEligibleForRemuneration: z.boolean().default(true),
});

router.post('/:id/actual-costs', async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    const input = actualCostSchema.parse(req.body);
    const lockToken = extractLockToken(req);

    const result = await withTransaction(async (client) => {
      const caseRes = await client.query('SELECT * FROM clinical_cases WHERE case_id = $1', [caseId]);
      if (caseRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const c = caseRes.rows[0];

      if (!assertCaseSpecialistOwnership(req, c) && req.user.roleCode !== ROLES.FINANCE_ACCOUNTANT) {
        await logAccessDenied(req, 'CASE_ACTUAL_COST', c.case_code, 'Unauthorized actual cost recording');
        throw forbidden('Only the responsible specialist (pre-audit) or Finance can record actual costs.');
      }

      if (isSpecialistRole(req.user.roleCode)) {
        if (['SUBMITTED_FOR_AUDIT', 'AUDITED', 'CLOSED', 'CANCELLED'].includes(c.status)) {
          throw unprocessable(`Cannot modify actual costs while case is in status ${c.status}.`);
        }
        await assertValidActiveLock(client, {
          patientId: c.patient_id,
          userId: req.user.userId,
          lockToken,
        });
      }

      // Check estimate vs projected actual variance
      const finRes = await client.query(
        'SELECT estimated_cost, actual_cost FROM v_case_financial_summary WHERE case_id = $1',
        [caseId]
      );
      const estimatedCost = Number(finRes.rows[0]?.estimated_cost || 0);
      const projectedActual = Number(finRes.rows[0]?.actual_cost || 0) + input.actualAmount;
      const variance = projectedActual - estimatedCost;

      if (estimatedCost > 0 && Math.abs(variance) > 0.009 && (!input.varianceReason || input.varianceReason.trim().length < 3)) {
        throw badRequest(
          `Actual cost (€${projectedActual.toFixed(2)}) differs from estimated cost (€${estimatedCost.toFixed(2)}) by €${variance.toFixed(2)}. Please provide a varianceReason.`
        );
      }

      const budgetCheck = await evaluateBudgetStatus(client, {
        patientId: c.patient_id,
        caseId,
        additionalActual: input.actualAmount,
      });

      const { rows } = await client.query(
        `INSERT INTO case_actual_costs (
           case_id, plan_id, service_date, description, actual_amount,
           variance_reason, is_eligible_for_remuneration, recorded_by_user_id
         ) VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          caseId,
          input.planId || null,
          input.serviceDate || null,
          input.description,
          input.actualAmount,
          input.varianceReason || null,
          input.isEligibleForRemuneration,
          req.user.userId,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'CASE_ACTUAL_COST',
        entityId: rows[0].actual_cost_id,
        action: 'CREATE',
        newValue: { ...rows[0], case_code: c.case_code, budgetOverrun: budgetCheck.overrun },
        reason: budgetCheck.overrun ? 'Budget overrun warning on actual cost' : null,
        ipAddress: req.ip,
      });

      return { actualCost: rows[0], budgetCheck };
    });

    res.status(201).json({
      actualCost: result.actualCost,
      budgetWarning: result.budgetCheck.overrun ? result.budgetCheck : null,
    });
  } catch (err) {
    next(err);
  }
});

// Upload attachment to case
router.post('/:id/attachments', upload.single('file'), async (req, res, next) => {
  try {
    const caseId = Number(req.params.id);
    if (!req.file) {
      throw badRequest('File is required');
    }

    const category = ['XRAY', 'PHOTOGRAPH', 'ASSESSMENT_IMAGE', 'REPORT', 'CONSENT', 'OTHER'].includes(req.body?.category)
      ? req.body.category
      : 'OTHER';
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const clinicalRecordId = req.body?.clinicalRecordId ? Number(req.body.clinicalRecordId) : null;
    const lockToken = extractLockToken(req);

    const attachment = await withTransaction(async (client) => {
      const caseRes = await client.query('SELECT * FROM clinical_cases WHERE case_id = $1', [caseId]);
      if (caseRes.rows.length === 0) {
        throw notFound('Clinical case not found');
      }
      const c = caseRes.rows[0];

      if (!assertCaseSpecialistOwnership(req, c)) {
        await logAccessDenied(req, 'ATTACHMENT', c.case_code, 'Unauthorized attachment upload');
        throw forbidden('Only the responsible specialist can upload attachments to this case.');
      }

      await assertValidActiveLock(client, {
        patientId: c.patient_id,
        userId: req.user.userId,
        lockToken,
      });

      const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
      const ext = path.extname(req.file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '');
      const storageKey = `${c.case_code.toLowerCase()}-${Date.now()}-${crypto.randomUUID()}${ext}`;

      await fs.mkdir(config.uploadDir, { recursive: true });
      await fs.writeFile(path.join(config.uploadDir, storageKey), req.file.buffer);

      const { rows } = await client.query(
        `INSERT INTO attachments (
           patient_id, case_id, clinical_record_id, category, file_name, storage_key,
           mime_type, file_size_bytes, sha256_checksum, description, uploaded_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          c.patient_id,
          caseId,
          clinicalRecordId,
          category,
          req.file.originalname,
          storageKey,
          req.file.mimetype,
          req.file.size,
          sha256,
          description,
          req.user.userId,
        ]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'ATTACHMENT',
        entityId: rows[0].attachment_id,
        action: 'CREATE',
        newValue: { case_code: c.case_code, file_name: rows[0].file_name, category, sha256 },
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.status(201).json({ attachment });
  } catch (err) {
    next(err);
  }
});

// Protected attachment download (only own-specialty specialist!)
router.get('/attachments/:attachmentId/download', async (req, res, next) => {
  try {
    const attachmentId = Number(req.params.attachmentId);
    const { rows } = await pool.query(
      `SELECT a.*, c.specialty_id, c.responsible_specialist_id, c.case_code
       FROM attachments a
       JOIN clinical_cases c ON c.case_id = a.case_id
       WHERE a.attachment_id = $1`,
      [attachmentId]
    );
    if (rows.length === 0) {
      throw notFound('Attachment not found');
    }
    const att = rows[0];

    const isOwnSpecialtySpecialist =
      isSpecialistRole(req.user.roleCode) && Number(att.specialty_id) === Number(req.user.specialtyId);

    if (!isOwnSpecialtySpecialist) {
      await logAccessDenied(req, 'ATTACHMENT', attachmentId, `Role ${req.user.roleCode} denied clinical attachment download`);
      throw forbidden('Only specialists of the owning specialty may view or download clinical attachments.');
    }

    const filePath = path.join(config.uploadDir, att.storage_key);
    const fileBuf = await fs.readFile(filePath).catch(() => null);
    if (!fileBuf) {
      throw notFound('Stored attachment file missing on disk');
    }

    res.setHeader('Content-Type', att.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(att.file_name)}"`);
    res.send(fileBuf);
  } catch (err) {
    next(err);
  }
});

export default router;
