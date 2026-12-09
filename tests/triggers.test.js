import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool, resetAndSeed, patientIdByCode, caseIdByCode } from './helpers.js';

describe('Database triggers', () => {
  before(async () => { await resetAndSeed(); });
  after(async () => { await pool.end(); });

  it('blocks UPDATE and DELETE on audit_logs (append-only)', async () => {
    const { rows } = await pool.query(
      `INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, reason)
       VALUES (NULL, 'TEST', '0', 'TRIGGER_CHECK', 'immutable')
       RETURNING audit_log_id`,
    );
    const id = rows[0].audit_log_id;
    await assert.rejects(
      () => pool.query(`UPDATE audit_logs SET reason = 'hack' WHERE audit_log_id = $1`, [id]),
      /append-only/i,
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM audit_logs WHERE audit_log_id = $1`, [id]),
      /append-only/i,
    );
  });

  it('blocks changing patient_code after insert', async () => {
    const patientId = await patientIdByCode('PAT-0001');
    await assert.rejects(
      () => pool.query(`UPDATE patients SET patient_code = 'PAT-9999' WHERE patient_id = $1`, [patientId]),
      /patient_code is immutable/i,
    );
  });

  it('rejects a case whose specialist specialty does not match', async () => {
    const patientId = await patientIdByCode('PAT-0001');
    const { rows: dent } = await pool.query(
      `SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'`,
    );
    const { rows: podSpec } = await pool.query(
      `SELECT specialist_id FROM specialists sp
       JOIN specialties s ON s.specialty_id = sp.specialty_id
       WHERE s.code = 'PODIATRY'`,
    );
    await assert.rejects(
      () => pool.query(
        `INSERT INTO cases (case_code, patient_id, specialty_id, responsible_specialist_id, status, primary_diagnosis)
         VALUES ('BAD-001', $1, $2, $3, 'OPEN', 'Mismatch test')`,
        [patientId, dent[0].specialty_id, podSpec[0].specialist_id],
      ),
      /must match responsible specialist specialty/i,
    );
  });

  it('stamps completed_date when case status becomes COMPLETED', async () => {
    const caseId = await caseIdByCode('POD-002');
    await pool.query(
      `UPDATE cases SET status = 'IN_PROGRESS', completed_date = NULL WHERE case_id = $1`,
      [caseId],
    );
    const { rows } = await pool.query(
      `UPDATE cases SET status = 'COMPLETED' WHERE case_id = $1
       RETURNING status, completed_date`,
      [caseId],
    );
    assert.equal(rows[0].status, 'COMPLETED');
    assert.ok(rows[0].completed_date, 'completed_date should be stamped by trigger');
  });

  it('stamps released_at when a lock status becomes RELEASED', async () => {
    const patientId = await patientIdByCode('PAT-0002');
    const { rows: users } = await pool.query(
      `SELECT user_id FROM users WHERE username = 'dr.wilson'`,
    );
    // Clear any active lock on this patient from other suites/seed leftovers.
    await pool.query(
      `UPDATE record_locks SET status = 'RELEASED', released_at = COALESCE(released_at, now())
       WHERE patient_id = $1 AND status = 'ACTIVE'`,
      [patientId],
    );
    const { rows: locked } = await pool.query(
      `INSERT INTO record_locks (patient_id, locked_by_user_id, expires_at, status)
       VALUES ($1, $2, now() + interval '15 minutes', 'ACTIVE')
       RETURNING lock_id, released_at`,
      [patientId, users[0].user_id],
    );
    assert.equal(locked[0].released_at, null);

    const { rows: released } = await pool.query(
      `UPDATE record_locks SET status = 'RELEASED' WHERE lock_id = $1
       RETURNING status, released_at`,
      [locked[0].lock_id],
    );
    assert.equal(released[0].status, 'RELEASED');
    assert.ok(released[0].released_at, 'released_at should be stamped by trigger');
  });

  it('blocks specialist double-booking of overlapping PENDING/CONFIRMED slots', async () => {
    // Seed APT-1005: Dr Brown 2026-12-10 11:30Z for 45 minutes.
    const patientId = await patientIdByCode('PAT-0003');
    const { rows: brown } = await pool.query(
      `SELECT sp.specialist_id, s.specialty_id
       FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id
       JOIN specialties s ON s.specialty_id = sp.specialty_id
       WHERE u.username = 'dr.brown'`,
    );
    await assert.rejects(
      () => pool.query(
        `INSERT INTO appointments (
           appointment_code, patient_id, specialist_id, specialty_id,
           scheduled_start, duration_minutes, appointment_type, status
         ) VALUES (
           'APT-OVERLAP', $1, $2, $3,
           '2026-12-10T11:45:00Z', 30, 'Double-book attempt', 'PENDING'
         )`,
        [patientId, brown[0].specialist_id, brown[0].specialty_id],
      ),
      /double-booking|overlaps appointment/i,
    );
  });
});
