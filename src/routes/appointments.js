import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, p.patient_code, p.full_name AS patient_name, u.full_name AS specialist_name
       FROM appointments a
       JOIN patients p ON p.patient_id = a.patient_id
       JOIN specialists sp ON sp.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = sp.user_id
       ORDER BY a.scheduled_start DESC`
    );
    res.json({ appointments: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const {
      patientId, specialistId, caseId, scheduledStart, durationMinutes,
      appointmentType, notes, reminderChannel,
    } = req.body || {};

    if (!patientId || !specialistId || !scheduledStart || !durationMinutes || !appointmentType) {
      throw badRequest('patientId, specialistId, scheduledStart, durationMinutes, appointmentType required');
    }

    const seq = await pool.query(`SELECT nextval('seq_appointment_code') AS n`);
    const code = `APT-${seq.rows[0].n}`;

    const { rows } = await pool.query(
      `INSERT INTO appointments (
         appointment_code, patient_id, specialist_id, case_id,
         scheduled_start, duration_minutes, appointment_type, status, notes,
         reminder_channel, reminder_status, created_by_user_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING',$8,$9,
         CASE WHEN $9 IS NULL THEN 'NONE' ELSE 'SCHEDULED' END, $10)
       RETURNING *`,
      [
        code, patientId, specialistId, caseId || null, scheduledStart,
        durationMinutes, appointmentType, notes || null,
        reminderChannel || 'EMAIL', req.user.userId,
      ]
    );
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'APPOINTMENT',
      entityId: code,
      action: 'CREATE',
    });
    res.status(201).json({ appointment: rows[0] });
  } catch (err) {
    next(err);
  }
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
  } catch (err) {
    next(err);
  }
});

/** Mock reminder dispatch — marks SCHEDULED reminders as SENT. */
router.post('/reminders/dispatch', requireRoles('ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE appointments
       SET reminder_status = 'SENT', reminder_sent_at = now()
       WHERE reminder_status = 'SCHEDULED'
       RETURNING appointment_id, appointment_code, reminder_channel, reminder_status, reminder_sent_at`
    );
    res.json({
      dispatched: rows.length,
      reminders: rows.map((r) => ({
        ...r,
        providerResponse: `MOCK-OK via ${r.reminder_channel}`,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/directory/specialists', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT sp.specialist_id, u.full_name, u.username, s.code AS specialty_code, s.name AS specialty_name
       FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = sp.specialty_id
       ORDER BY u.full_name`
    );
    res.json({ specialists: rows });
  } catch (err) {
    next(err);
  }
});

export default router;
