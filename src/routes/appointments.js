import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

async function assertNoSpecialistConflict({ specialistId, scheduledStart, durationMinutes, excludeId = null }) {
  const start = new Date(scheduledStart);
  const end = new Date(start.getTime() + Number(durationMinutes) * 60000);
  const { rows } = await pool.query(
    `SELECT appointment_code, scheduled_start, duration_minutes
     FROM appointments
     WHERE specialist_id = $1
       AND status IN ('PENDING', 'CONFIRMED')
       AND ($2::bigint IS NULL OR appointment_id <> $2)
       AND scheduled_start < $4::timestamptz
       AND (scheduled_start + make_interval(mins => duration_minutes)) > $3::timestamptz`,
    [specialistId, excludeId, start.toISOString(), end.toISOString()]
  );
  if (rows.length > 0) {
    throw conflict(`Specialist has overlapping appointment ${rows[0].appointment_code}`);
  }
}

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, p.patient_code, p.full_name AS patient_name, u.full_name AS specialist_name,
              s.name AS department_name, s.code AS specialty_code
       FROM appointments a
       JOIN patients p ON p.patient_id = a.patient_id
       JOIN specialists sp ON sp.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = a.specialty_id
       ORDER BY a.scheduled_start DESC`
    );
    res.json({ appointments: rows });
  } catch (err) { next(err); }
});

router.post('/', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const {
      patientId, specialistId, caseId, scheduledStart, durationMinutes,
      appointmentType, notes, reminderChannel, reminderLeadMinutes,
    } = req.body || {};
    if (!patientId || !specialistId || !scheduledStart || !durationMinutes || !appointmentType) {
      throw badRequest('patientId, specialistId, scheduledStart, durationMinutes, appointmentType required');
    }

    const patient = await pool.query('SELECT patient_id FROM patients WHERE patient_id = $1', [patientId]);
    if (patient.rows.length === 0) throw badRequest('Patient not found');

    const spec = await pool.query(
      `SELECT sp.specialist_id, sp.specialty_id FROM specialists sp WHERE sp.specialist_id = $1`,
      [specialistId]
    );
    if (spec.rows.length === 0) throw badRequest('Unknown specialist');

    await assertNoSpecialistConflict({
      specialistId, scheduledStart, durationMinutes,
    });

    const seq = await pool.query(`SELECT nextval('seq_appointment_code') AS n`);
    const code = `APT-${seq.rows[0].n}`;
    const channel = reminderChannel || 'EMAIL';
    const lead = reminderLeadMinutes == null ? 1440 : Number(reminderLeadMinutes);

    const { rows } = await pool.query(
      `INSERT INTO appointments (
         appointment_code, patient_id, specialist_id, specialty_id, case_id,
         scheduled_start, duration_minutes, appointment_type, status, notes,
         reminder_channel, reminder_lead_minutes, reminder_status, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING',$9,$10,$11,'SCHEDULED',$12)
       RETURNING *`,
      [
        code, patientId, specialistId, spec.rows[0].specialty_id, caseId || null,
        scheduledStart, durationMinutes, appointmentType, notes || null,
        channel, lead, req.user.userId,
      ]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'APPOINTMENT', entityId: code, action: 'CREATE',
    });
    res.status(201).json({ appointment: rows[0] });
  } catch (err) { next(err); }
});

router.patch('/:appointmentId/reschedule', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const id = Number(req.params.appointmentId);
    const { scheduledStart, durationMinutes } = req.body || {};
    if (!scheduledStart) throw badRequest('scheduledStart required');

    const existing = await pool.query('SELECT * FROM appointments WHERE appointment_id = $1', [id]);
    if (existing.rows.length === 0) throw notFound('Appointment not found');
    const appt = existing.rows[0];
    if (['CANCELLED', 'COMPLETED'].includes(appt.status)) {
      throw badRequest('Cannot reschedule a cancelled/completed appointment');
    }
    const mins = durationMinutes || appt.duration_minutes;
    await assertNoSpecialistConflict({
      specialistId: appt.specialist_id,
      scheduledStart,
      durationMinutes: mins,
      excludeId: id,
    });

    const { rows } = await pool.query(
      `UPDATE appointments SET
         scheduled_start = $2,
         duration_minutes = $3,
         reminder_status = CASE WHEN reminder_channel IS NULL THEN 'NONE' ELSE 'SCHEDULED' END,
         reminder_sent_at = NULL,
         status = CASE WHEN status = 'MISSED' THEN 'PENDING' ELSE status END
       WHERE appointment_id = $1 RETURNING *`,
      [id, scheduledStart, mins]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'APPOINTMENT', entityId: rows[0].appointment_code, action: 'UPDATE',
      details: { rescheduled: true, scheduledStart },
    });
    res.json({ appointment: rows[0] });
  } catch (err) { next(err); }
});

router.patch('/:appointmentId/status', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN', 'DENTIST', 'PODIATRIST'), async (req, res, next) => {
  try {
    const id = Number(req.params.appointmentId);
    const { status } = req.body || {};
    const allowed = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'MISSED'];
    if (!allowed.includes(status)) throw badRequest('Invalid status');
    const { rows } = await pool.query(
      `UPDATE appointments SET status = $2 WHERE appointment_id = $1 RETURNING *`,
      [id, status]
    );
    if (rows.length === 0) throw notFound('Appointment not found');
    res.json({ appointment: rows[0] });
  } catch (err) { next(err); }
});

router.post('/reminders/dispatch', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE appointments
       SET reminder_status = 'SENT', reminder_sent_at = now()
       WHERE reminder_status = 'SCHEDULED'
         AND status NOT IN ('CANCELLED', 'COMPLETED')
       RETURNING appointment_id, appointment_code, reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at`
    );
    res.json({
      dispatched: rows.length,
      reminders: rows.map((r) => ({
        ...r,
        providerResponse: `MOCK-OK via ${r.reminder_channel} (lead ${r.reminder_lead_minutes} min)`,
      })),
    });
  } catch (err) { next(err); }
});

router.get('/directory/specialists', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT sp.specialist_id, u.full_name, u.username, s.code AS specialty_code,
              s.name AS specialty_name, s.department_name
       FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = sp.specialty_id
       ORDER BY u.full_name`
    );
    res.json({ specialists: rows });
  } catch (err) { next(err); }
});

export default router;
