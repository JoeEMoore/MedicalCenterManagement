import express from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { ROLES, isSpecialistRole, logAccessDenied, requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/errors.js';

const router = express.Router();
router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const conditions = [];
    const params = [];

    if (req.query.patientId) {
      params.push(Number(req.query.patientId));
      conditions.push(`a.patient_id = $${params.length}`);
    }
    if (req.query.specialistId) {
      params.push(Number(req.query.specialistId));
      conditions.push(`a.specialist_id = $${params.length}`);
    }
    if (req.query.status) {
      params.push(String(req.query.status));
      conditions.push(`a.status = $${params.length}`);
    }
    if (req.query.date) {
      params.push(String(req.query.date));
      conditions.push(`a.scheduled_start::date = $${params.length}::date`);
    }

    // Specialists default to viewing their own appointments unless filtering a specific patient
    if (isSpecialistRole(req.user.roleCode) && !req.query.patientId && req.user.specialistId) {
      params.push(req.user.specialistId);
      conditions.push(`a.specialist_id = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT a.*,
              p.patient_code, p.first_name || ' ' || p.last_name AS patient_name,
              u.full_name AS specialist_name,
              sp.name AS specialty_name,
              r.room_code, r.name AS room_name,
              c.case_code,
              COALESCE((
                SELECT json_agg(rem ORDER BY rem.scheduled_send_at)
                FROM appointment_reminders rem WHERE rem.appointment_id = a.appointment_id
              ), '[]'::json) AS reminders
       FROM appointments a
       JOIN patients p ON p.patient_id = a.patient_id
       JOIN specialists s ON s.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = s.user_id
       JOIN specialties sp ON sp.specialty_id = a.specialty_id
       LEFT JOIN rooms r ON r.room_id = a.room_id
       LEFT JOIN clinical_cases c ON c.case_id = a.case_id
       ${where}
       ORDER BY a.scheduled_start DESC`,
      params
    );
    res.json({ appointments: rows });
  } catch (err) {
    next(err);
  }
});

// Check specialist & room conflicts for a proposed time window
router.get('/availability', async (req, res, next) => {
  try {
    const specialistId = req.query.specialistId ? Number(req.query.specialistId) : null;
    const roomId = req.query.roomId ? Number(req.query.roomId) : null;
    const date = req.query.date ? String(req.query.date) : new Date().toISOString().slice(0, 10);

    const conditions = ["a.status IN ('PENDING', 'CONFIRMED')", 'a.scheduled_start::date = $1::date'];
    const params = [date];

    if (specialistId) {
      params.push(specialistId);
      conditions.push(`a.specialist_id = $${params.length}`);
    }
    if (roomId) {
      params.push(roomId);
      conditions.push(`a.room_id = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT a.appointment_id, a.appointment_code, a.specialist_id, a.room_id,
              a.scheduled_start, a.scheduled_end, a.duration_minutes, a.status,
              u.full_name AS specialist_name, r.name AS room_name
       FROM appointments a
       JOIN specialists s ON s.specialist_id = a.specialist_id
       JOIN users u ON u.user_id = s.user_id
       LEFT JOIN rooms r ON r.room_id = a.room_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.scheduled_start ASC`,
      params
    );

    res.json({ date, bookedSlots: rows });
  } catch (err) {
    next(err);
  }
});

const createAppointmentSchema = z.object({
  patientId: z.number().int().positive(),
  specialistId: z.number().int().positive(),
  caseId: z.number().int().positive().optional().nullable(),
  roomId: z.number().int().positive().optional().nullable(),
  scheduledStart: z.string().datetime({ offset: true }).or(z.string().min(10)),
  durationMinutes: z.number().int().min(5).max(480),
  appointmentType: z.string().trim().min(2).max(100),
  status: z.enum(['PENDING', 'CONFIRMED']).default('CONFIRMED'),
  notes: z.string().trim().optional().nullable(),
  reminder: z.object({
    channel: z.enum(['EMAIL', 'SMS', 'MOCK']).default('EMAIL'),
    leadTimeMinutes: z.number().int().min(0).max(43200).default(1440),
  }).optional(),
});

router.post('/', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const input = createAppointmentSchema.parse(req.body);
    const startDate = new Date(input.scheduledStart);
    if (Number.isNaN(startDate.getTime())) {
      throw badRequest('Invalid scheduledStart timestamp');
    }

    const created = await withTransaction(async (client) => {
      const spRes = await client.query(
        'SELECT specialist_id, specialty_id FROM specialists WHERE specialist_id = $1 AND is_active = TRUE',
        [input.specialistId]
      );
      if (spRes.rows.length === 0) {
        throw notFound('Active specialist not found');
      }
      const specialtyId = spRes.rows[0].specialty_id;

      const seqRes = await client.query("SELECT nextval('seq_appointment_code') AS seq");
      const appointmentCode = `APT-${seqRes.rows[0].seq}`;

      const scheduledEnd = new Date(startDate.getTime() + input.durationMinutes * 60 * 1000);

      // App-level conflict pre-check (also backed by PostgreSQL GiST EXCLUDE constraints!)
      const conflictRes = await client.query(
        `SELECT appointment_code, specialist_id, room_id, scheduled_start, scheduled_end
         FROM appointments
         WHERE status IN ('PENDING', 'CONFIRMED')
           AND tstzrange(scheduled_start, scheduled_end, '[)') && tstzrange($1::timestamptz, $2::timestamptz, '[)')
           AND (specialist_id = $3 OR ($4::bigint IS NOT NULL AND room_id = $4))`,
        [startDate.toISOString(), scheduledEnd.toISOString(), input.specialistId, input.roomId || null]
      );
      if (conflictRes.rows.length > 0) {
        throw conflict(
          `Scheduling conflict with existing appointment ${conflictRes.rows[0].appointment_code}. Choose a different time, specialist, or room.`,
          { conflicts: conflictRes.rows },
          'SCHEDULING_CONFLICT'
        );
      }

      const { rows } = await client.query(
        `INSERT INTO appointments (
           appointment_code, patient_id, specialist_id, specialty_id, case_id, room_id,
           scheduled_start, duration_minutes, scheduled_end, appointment_type, status, notes, created_by_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          appointmentCode,
          input.patientId,
          input.specialistId,
          specialtyId,
          input.caseId || null,
          input.roomId || null,
          startDate.toISOString(),
          input.durationMinutes,
          scheduledEnd.toISOString(),
          input.appointmentType,
          input.status,
          input.notes || null,
          req.user.userId,
        ]
      );
      const apt = rows[0];

      const rem = input.reminder || { channel: 'EMAIL', leadTimeMinutes: 1440 };
      const sendAt = new Date(startDate.getTime() - rem.leadTimeMinutes * 60 * 1000);
      await client.query(
        `INSERT INTO appointment_reminders (
           appointment_id, channel, lead_time_minutes, scheduled_send_at, delivery_status
         ) VALUES ($1, $2, $3, $4, 'SCHEDULED')`,
        [apt.appointment_id, rem.channel, rem.leadTimeMinutes, sendAt.toISOString()]
      );

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'APPOINTMENT',
        entityId: apt.appointment_code,
        action: 'CREATE',
        newValue: apt,
        ipAddress: req.ip,
      });

      return apt;
    });

    res.status(201).json({ appointment: created });
  } catch (err) {
    next(err);
  }
});

const updateAppointmentSchema = z.object({
  scheduledStart: z.string().optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  roomId: z.number().int().positive().optional().nullable(),
  status: z.enum(['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'MISSED']).optional(),
  notes: z.string().trim().optional().nullable(),
});

router.patch('/:id', async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);
    const input = updateAppointmentSchema.parse(req.body);
    const role = req.user.roleCode;

    if (role === ROLES.FINANCE_ACCOUNTANT) {
      await logAccessDenied(req, 'APPOINTMENT', appointmentId, 'Finance role cannot modify appointments');
      throw forbidden('Finance/Accountant cannot modify appointments.');
    }

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query('SELECT * FROM appointments WHERE appointment_id = $1 FOR UPDATE', [appointmentId]);
      if (prevRes.rows.length === 0) {
        throw notFound('Appointment not found');
      }
      const prev = prevRes.rows[0];

      if (isSpecialistRole(role)) {
        if (Number(prev.specialist_id) !== Number(req.user.specialistId)) {
          await logAccessDenied(req, 'APPOINTMENT', prev.appointment_code, 'Specialist cannot modify another specialist appointment');
          throw forbidden('You can only update status for your own appointments.');
        }
        if (input.scheduledStart !== undefined || input.durationMinutes !== undefined || input.roomId !== undefined) {
          throw forbidden('Only Receptionist/Admin may reschedule appointments or change rooms.');
        }
      }

      const nextStart = input.scheduledStart ? new Date(input.scheduledStart) : new Date(prev.scheduled_start);
      const nextDuration = input.durationMinutes ?? prev.duration_minutes;
      const nextEnd = new Date(nextStart.getTime() + nextDuration * 60 * 1000);
      const nextStatus = input.status ?? prev.status;
      const nextRoom = input.roomId !== undefined ? input.roomId : prev.room_id;

      const { rows } = await client.query(
        `UPDATE appointments
         SET scheduled_start = $2,
             duration_minutes = $3,
             scheduled_end = $4,
             room_id = $5,
             status = $6,
             notes = $7
         WHERE appointment_id = $1
         RETURNING *`,
        [
          appointmentId,
          nextStart.toISOString(),
          nextDuration,
          nextEnd.toISOString(),
          nextRoom,
          nextStatus,
          input.notes !== undefined ? input.notes : prev.notes,
        ]
      );

      if (nextStatus === 'CANCELLED' || nextStatus === 'MISSED') {
        await client.query(
          `UPDATE appointment_reminders
           SET delivery_status = 'CANCELLED'
           WHERE appointment_id = $1 AND delivery_status = 'SCHEDULED'`,
          [appointmentId]
        );
      } else if (input.scheduledStart) {
        await client.query(
          `UPDATE appointment_reminders
           SET scheduled_send_at = $2::timestamptz - make_interval(mins => lead_time_minutes)
           WHERE appointment_id = $1 AND delivery_status = 'SCHEDULED'`,
          [appointmentId, nextStart.toISOString()]
        );
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'APPOINTMENT',
        entityId: prev.appointment_code,
        action: nextStatus !== prev.status ? 'STATUS_CHANGE' : 'UPDATE',
        previousValue: prev,
        newValue: rows[0],
        ipAddress: req.ip,
      });

      return rows[0];
    });

    res.json({ appointment: updated });
  } catch (err) {
    next(err);
  }
});

// Mock reminder dispatcher for a specific appointment (or simulate failure if ?simulateFail=true)
router.post('/:id/reminders/dispatch', requireRoles(ROLES.ADMIN_RECEPTIONIST, ROLES.SYSTEM_ADMIN), async (req, res, next) => {
  try {
    const appointmentId = Number(req.params.id);
    const simulateFail = Boolean(req.body?.simulateFail);

    const dispatched = await withTransaction(async (client) => {
      const remRes = await client.query(
        `SELECT r.*, a.appointment_code, p.email, p.phone, p.first_name, p.last_name
         FROM appointment_reminders r
         JOIN appointments a ON a.appointment_id = r.appointment_id
         JOIN patients p ON p.patient_id = a.patient_id
         WHERE r.appointment_id = $1 AND r.delivery_status IN ('SCHEDULED', 'FAILED')`,
        [appointmentId]
      );

      if (remRes.rows.length === 0) {
        throw notFound('No pending or failed reminders found for this appointment.');
      }

      const results = [];
      for (const r of remRes.rows) {
        const nextStatus = simulateFail ? 'FAILED' : 'SENT';
        const providerResp = simulateFail
          ? `MOCK-ERROR: Simulated ${r.channel} gateway timeout`
          : `MOCK-SENT (${r.channel}): Delivered reminder for ${r.appointment_code} to ${r.first_name} ${r.last_name} (${r.channel === 'SMS' ? r.phone : r.email})`;

        const { rows } = await client.query(
          `UPDATE appointment_reminders
           SET delivery_status = $2::varchar,
               sent_at = CASE WHEN $2::text = 'SENT' THEN now() ELSE NULL END,
               provider_response = $3
           WHERE reminder_id = $1
           RETURNING *`,
          [r.reminder_id, nextStatus, providerResp]
        );
        results.push(rows[0]);
      }

      await writeAuditLog(client, {
        actorUserId: req.user.userId,
        entityType: 'APPOINTMENT_REMINDER',
        entityId: appointmentId,
        action: 'UPDATE',
        newValue: { dispatchedCount: results.length, simulateFail },
        ipAddress: req.ip,
      });

      return results;
    });

    res.json({ reminders: dispatched });
  } catch (err) {
    next(err);
  }
});

export default router;
