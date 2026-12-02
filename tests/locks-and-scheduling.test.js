import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetAndSeed, loginAs, acquireLock } from './helpers.js';

describe('Concurrent-Edit Record Locks (15-min Lease, Read-Only, Override) & Appointment GiST Conflicts', () => {
  let drBrown;
  let drWilson;
  let receptionist;
  let sysadmin;
  let johnSmithId;
  let johnVersion;

  before(async () => {
    await resetAndSeed();
    drBrown = await loginAs('dr.brown');
    drWilson = await loginAs('dr.wilson');
    receptionist = await loginAs('receptionist');
    sysadmin = await loginAs('sysadmin');

    const patRes = await request(app)
      .get('/api/patients?q=PAT-0001')
      .set(drBrown.authHeader);
    johnSmithId = patRes.body.patients[0].patient_id;
    johnVersion = patRes.body.patients[0].version;
  });

  after(async () => {
    await pool.end();
  });

  it('enforces single-writer lock, read-only access while locked, waiting requests, optimistic version check, and handoff', async () => {
    // 1. Dr. Brown acquires edit lock on John Smith (PAT-0001)
    const brownLock = await acquireLock(drBrown.token, johnSmithId);
    assert.ok(brownLock.lock_token);
    assert.equal(brownLock.status, 'ACTIVE');

    // 2. Dr. Wilson still has read-only GET access and sees clear lock holder metadata
    const wilsonRead = await request(app)
      .get(`/api/patients/${johnSmithId}`)
      .set(drWilson.authHeader);
    assert.equal(wilsonRead.status, 200);
    assert.equal(wilsonRead.body.lockStatus.isLocked, true);
    assert.equal(wilsonRead.body.lockStatus.activeLock.lockedByName, 'Dr. Michael Brown');

    // 3. Dr. Wilson cannot acquire lock (423 Locked) or mutate patient (423 Locked)
    const wilsonAcquire = await request(app)
      .post(`/api/patients/${johnSmithId}/lock/acquire`)
      .set(drWilson.authHeader)
      .send({});
    assert.equal(wilsonAcquire.status, 423);
    assert.match(wilsonAcquire.body.error.message, /Dr\. Michael Brown/i);

    const wilsonWrite = await request(app)
      .patch(`/api/patients/${johnSmithId}`)
      .set(drWilson.authHeader)
      .set('X-Lock-Token', brownLock.lock_token) // even if leaked, owned by Dr. Brown!
      .send({ version: johnVersion, generalMedicalNotes: 'Unauthorized write' });
    assert.equal(wilsonWrite.status, 423);

    // 4. Dr. Wilson submits a waiting lock request
    const reqRes = await request(app)
      .post(`/api/patients/${johnSmithId}/lock/request`)
      .set(drWilson.authHeader)
      .send({ note: 'Need to update podiatry follow-up' });
    assert.equal(reqRes.status, 201);
    assert.equal(reqRes.body.lockRequest.status, 'WAITING');

    // 5. Dr. Brown updates patient with stale version -> 409 Conflict; with current version -> 200
    const staleUpdate = await request(app)
      .patch(`/api/patients/${johnSmithId}`)
      .set(drBrown.authHeader)
      .set('X-Lock-Token', brownLock.lock_token)
      .send({ version: johnVersion + 99, generalMedicalNotes: 'Stale test' });
    assert.equal(staleUpdate.status, 409);

    const validUpdate = await request(app)
      .patch(`/api/patients/${johnSmithId}`)
      .set(drBrown.authHeader)
      .set('X-Lock-Token', brownLock.lock_token)
      .send({
        version: johnVersion,
        generalMedicalNotes: 'Allergic to penicillin. Dental cleaning completed.',
      });
    assert.equal(validUpdate.status, 200);
    assert.equal(validUpdate.body.patient.version, johnVersion + 1);
    johnVersion = validUpdate.body.patient.version;

    // 6. Dr. Brown releases lock -> Dr. Wilson immediately acquires it and waiting request is fulfilled
    const relRes = await request(app)
      .post(`/api/patients/${johnSmithId}/lock/release`)
      .set(drBrown.authHeader)
      .send({ lockToken: brownLock.lock_token });
    assert.equal(relRes.status, 200);

    const wilsonLock = await acquireLock(drWilson.token, johnSmithId);
    assert.ok(wilsonLock.lock_token);

    const reqRows = await pool.query(
      'SELECT status FROM record_lock_requests WHERE request_id = $1',
      [reqRes.body.lockRequest.request_id]
    );
    assert.equal(reqRows.rows[0].status, 'FULFILLED');

    await request(app)
      .post(`/api/patients/${johnSmithId}/lock/release`)
      .set(drWilson.authHeader)
      .send({ lockToken: wilsonLock.lock_token });
  });

  it('auto-expires stale 15-minute leases and allows another clinician to take over', async () => {
    const brownLock = await acquireLock(drBrown.token, johnSmithId);

    // Simulate lease expiry in PostgreSQL (respecting expires_at > locked_at constraint)
    await pool.query(
      `UPDATE record_locks
       SET locked_at = now() - interval '20 minutes',
           expires_at = now() - interval '5 minutes'
       WHERE lock_id = $1`,
      [brownLock.lock_id]
    );

    // Dr. Brown's stale token is rejected with 423
    const staleWrite = await request(app)
      .patch(`/api/patients/${johnSmithId}`)
      .set(drBrown.authHeader)
      .set('X-Lock-Token', brownLock.lock_token)
      .send({ version: johnVersion, generalMedicalNotes: 'After timeout' });
    assert.equal(staleWrite.status, 423);

    // Dr. Wilson immediately acquires the lock as expired lock is retired
    const wilsonLock = await acquireLock(drWilson.token, johnSmithId);
    assert.ok(wilsonLock.lock_token);

    const oldRow = await pool.query('SELECT status FROM record_locks WHERE lock_id = $1', [brownLock.lock_id]);
    assert.equal(oldRow.rows[0].status, 'EXPIRED');

    await request(app)
      .post(`/api/patients/${johnSmithId}/lock/release`)
      .set(drWilson.authHeader)
      .send({ lockToken: wilsonLock.lock_token });
  });

  it('requires mandatory reason for SYSTEM_ADMIN force override and logs OVERRIDE in audit_logs', async () => {
    const brownLock = await acquireLock(drBrown.token, johnSmithId);

    const noReason = await request(app)
      .post(`/api/patients/${johnSmithId}/lock/override`)
      .set(sysadmin.authHeader)
      .send({});
    assert.equal(noReason.status, 400);

    const overrideOk = await request(app)
      .post(`/api/patients/${johnSmithId}/lock/override`)
      .set(sysadmin.authHeader)
      .send({ reason: 'Clinician workstation disconnected during emergency consultation' });
    assert.equal(overrideOk.status, 200);
    assert.equal(overrideOk.body.lock.status, 'OVERRIDDEN');

    const auditCheck = await pool.query(
      `SELECT * FROM audit_logs WHERE entity_type = 'RECORD_LOCK' AND entity_id = $1 AND action = 'LOCK_OVERRIDE'`,
      [String(brownLock.lock_id)]
    );
    assert.equal(auditCheck.rows.length, 1);
  });

  it('prevents overlapping specialist and room appointments at DB level (PostgreSQL GiST EXCLUDE -> 409)', async () => {
    const specsRes = await request(app)
      .get('/api/specialties/directory/specialists')
      .set(receptionist.authHeader);
    const roomsRes = await request(app)
      .get('/api/specialties/directory/rooms')
      .set(receptionist.authHeader);

    const dentalSpec = specsRes.body.specialists.find((s) => s.specialty_code === 'DENTISTRY');
    const podSpec = specsRes.body.specialists.find((s) => s.specialty_code === 'PODIATRY');
    const room1 = roomsRes.body.rooms[0];

    // Create initial appointment 2026-12-22 10:00-10:45 UTC
    const first = await request(app)
      .post('/api/appointments')
      .set(receptionist.authHeader)
      .send({
        patientId: johnSmithId,
        specialtyId: dentalSpec.specialty_id,
        specialistId: dentalSpec.specialist_id,
        roomId: room1.room_id,
        scheduledStart: '2026-12-22T10:00:00Z',
        durationMinutes: 45,
        appointmentType: 'Follow-up Check',
      });
    assert.equal(first.status, 201);

    // Overlapping specialist at 10:30-11:00 -> 409
    const overlapSpecialist = await request(app)
      .post('/api/appointments')
      .set(receptionist.authHeader)
      .send({
        patientId: johnSmithId,
        specialtyId: dentalSpec.specialty_id,
        specialistId: dentalSpec.specialist_id,
        scheduledStart: '2026-12-22T10:30:00Z',
        durationMinutes: 30,
        appointmentType: 'Overlap Test',
      });
    assert.equal(overlapSpecialist.status, 409);

    // Overlapping room with a DIFFERENT specialist -> 409
    const overlapRoom = await request(app)
      .post('/api/appointments')
      .set(receptionist.authHeader)
      .send({
        patientId: johnSmithId,
        specialtyId: podSpec.specialty_id,
        specialistId: podSpec.specialist_id,
        roomId: room1.room_id,
        scheduledStart: '2026-12-22T10:15:00Z',
        durationMinutes: 30,
        appointmentType: 'Room Conflict Test',
      });
    assert.equal(overlapRoom.status, 409);

    // Non-overlapping adjacent slot 10:45-11:15 succeeds + mock reminder dispatch works
    const adjacent = await request(app)
      .post('/api/appointments')
      .set(receptionist.authHeader)
      .send({
        patientId: johnSmithId,
        specialtyId: dentalSpec.specialty_id,
        specialistId: dentalSpec.specialist_id,
        roomId: room1.room_id,
        scheduledStart: '2026-12-22T10:45:00Z',
        durationMinutes: 30,
        appointmentType: 'Adjacent Slot',
      });
    assert.equal(adjacent.status, 201);

    const remRes = await request(app)
      .post(`/api/appointments/${adjacent.body.appointment.appointment_id}/reminders/dispatch`)
      .set(receptionist.authHeader)
      .send({});
    assert.equal(remRes.status, 200);
    assert.equal(remRes.body.reminders.length, 1);
    assert.equal(remRes.body.reminders[0].delivery_status, 'SENT');
  });
});
