import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetAndSeed, loginAs, patientIdByCode, caseIdByCode } from './helpers.js';

describe('RBAC & audit log immutability', () => {
  before(async () => {
    await resetAndSeed();
  });

  after(async () => {
    await pool.end();
  });

  it('denies receptionist access to specialist payments and clinical records', async () => {
    const { authHeader } = await loginAs('receptionist');
    const pay = await request(app).get('/api/finance/specialist-payments').set(authHeader);
    assert.equal(pay.status, 403);

    const caseId = await caseIdByCode('DEN-001');
    const clinical = await request(app).get(`/api/cases/${caseId}/records`).set(authHeader);
    assert.equal(clinical.status, 403);
  });

  it('denies finance from acquiring patient locks or scheduling', async () => {
    const { authHeader } = await loginAs('finance');
    const patientId = await patientIdByCode('PAT-0001');
    const lock = await request(app)
      .post(`/api/patients/${patientId}/lock/acquire`)
      .set(authHeader)
      .send({});
    assert.equal(lock.status, 403);

    const appt = await request(app)
      .post('/api/appointments')
      .set(authHeader)
      .send({
        patientId,
        specialistId: 1,
        scheduledStart: new Date().toISOString(),
        durationMinutes: 30,
        appointmentType: 'Test',
      });
    assert.equal(appt.status, 403);
  });

  it('enforces cross-specialty clinical isolation', async () => {
    const brown = await loginAs('dr.brown');
    const wilson = await loginAs('dr.wilson');
    const denId = await caseIdByCode('DEN-001');
    const podId = await caseIdByCode('POD-001');

    const ok = await request(app).get(`/api/cases/${denId}/records`).set(brown.authHeader);
    assert.equal(ok.status, 200);
    assert.ok(ok.body.records[0].specialty_data);

    const denied = await request(app).get(`/api/cases/${podId}/records`).set(brown.authHeader);
    assert.equal(denied.status, 403);

    const podOk = await request(app).get(`/api/cases/${podId}/records`).set(wilson.authHeader);
    assert.equal(podOk.status, 200);
  });

  it('redacts specialty_data on patient profile for other specialty', async () => {
    const { authHeader } = await loginAs('dr.brown');
    const patientId = await patientIdByCode('PAT-0001');
    const res = await request(app).get(`/api/patients/${patientId}`).set(authHeader);
    assert.equal(res.status, 200);
    const dental = res.body.clinicalRecords.find((r) => r.specialty_code === 'DENTISTRY');
    const pod = res.body.clinicalRecords.find((r) => r.specialty_code === 'PODIATRY');
    assert.equal(dental.clinical_redacted, false);
    assert.ok(dental.specialty_data);
    assert.equal(pod.clinical_redacted, true);
    assert.equal(pod.specialty_data, null);
  });

  it('logs ACCESS_DENIED and blocks audit_logs mutation', async () => {
    const { authHeader } = await loginAs('receptionist');
    await request(app).get('/api/finance/specialist-payments').set(authHeader);

    const { rows } = await pool.query(
      `SELECT * FROM audit_logs WHERE action = 'ACCESS_DENIED' ORDER BY occurred_at DESC LIMIT 1`
    );
    assert.ok(rows.length === 1);

    await assert.rejects(
      () => pool.query(`UPDATE audit_logs SET reason = 'hack' WHERE audit_log_id = $1`, [rows[0].audit_log_id]),
      /append-only/i
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM audit_logs WHERE audit_log_id = $1`, [rows[0].audit_log_id]),
      /append-only/i
    );
  });

  it('rejects inactive user login after deactivation', async () => {
    const admin = await loginAs('sysadmin');
    const { rows } = await pool.query(`SELECT user_id FROM users WHERE username = 'dr.wilson'`);
    const deactivate = await request(app)
      .patch(`/api/admin/users/${rows[0].user_id}/active`)
      .set(admin.authHeader)
      .send({ isActive: false });
    assert.equal(deactivate.status, 200);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'dr.wilson', password: 'DemoPass123!' });
    assert.equal(login.status, 401);

    // reactivate for other suites if shared DB — this suite owns the process
    await pool.query(`UPDATE users SET is_active = TRUE WHERE user_id = $1`, [rows[0].user_id]);
  });
});
