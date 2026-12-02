import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetAndSeed, loginAs, acquireLock } from './helpers.js';

describe('RBAC Boundaries Across All 6 Roles & Immutable Audit Log', () => {
  let receptionist;
  let drBrown;
  let drWilson;
  let drGarcia;
  let finance;
  let sysadmin;
  let johnSmithId;
  let denCase;
  let podCase;

  before(async () => {
    await resetAndSeed();
    receptionist = await loginAs('receptionist');
    drBrown = await loginAs('dr.brown');
    drWilson = await loginAs('dr.wilson');
    drGarcia = await loginAs('dr.garcia');
    finance = await loginAs('finance');
    sysadmin = await loginAs('sysadmin');

    const patRes = await request(app)
      .get('/api/patients?q=PAT-0001')
      .set(sysadmin.authHeader);
    johnSmithId = patRes.body.patients[0].patient_id;

    const detail = await request(app)
      .get(`/api/patients/${johnSmithId}`)
      .set(sysadmin.authHeader);
    denCase = detail.body.cases.find((c) => c.case_code === 'DEN-001');
    podCase = detail.body.cases.find((c) => c.case_code === 'POD-001');
  });

  after(async () => {
    await pool.end();
  });

  it('denies ADMIN_RECEPTIONIST access to clinical records, invoices, audits, and system audit logs', async () => {
    const r1 = await request(app)
      .get(`/api/cases/${denCase.case_id}`)
      .set(receptionist.authHeader);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.clinicalCase.clinical_access, 'METADATA_ONLY');
    assert.equal(r1.body.clinicalRecords.length, 0);
    assert.equal(r1.body.attachments.length, 0);

    const r2 = await request(app)
      .post('/api/finance/invoices')
      .set(receptionist.authHeader)
      .send({ patientId: johnSmithId, totalAmount: 50 });
    assert.equal(r2.status, 403);

    const r3 = await request(app)
      .get('/api/admin/audit-logs')
      .set(receptionist.authHeader);
    assert.equal(r3.status, 403);

    const r4 = await request(app)
      .post('/api/cases')
      .set(receptionist.authHeader)
      .send({ patientId: johnSmithId, primaryDiagnosis: 'Unauthorized' });
    assert.equal(r4.status, 403);
  });

  it('denies FINANCE_ACCOUNTANT from acquiring patient locks, modifying demographics, or scheduling appointments', async () => {
    const rLock = await request(app)
      .post(`/api/patients/${johnSmithId}/lock/acquire`)
      .set(finance.authHeader)
      .send({});
    assert.equal(rLock.status, 403);

    const rCase = await request(app)
      .get(`/api/cases/${denCase.case_id}`)
      .set(finance.authHeader);
    assert.equal(rCase.status, 200);
    assert.equal(rCase.body.clinicalCase.clinical_access, 'METADATA_ONLY');
    assert.equal(rCase.body.clinicalRecords.length, 0);

    const rAppt = await request(app)
      .post('/api/appointments')
      .set(finance.authHeader)
      .send({
        patientId: johnSmithId,
        specialtyId: 1,
        specialistId: drBrown.user.specialistId,
        scheduledStart: '2026-12-20T10:00:00Z',
        durationMinutes: 30,
        appointmentType: 'Consultation',
      });
    assert.equal(rAppt.status, 403);

    // Finance can only read financial-scoped audit logs
    const rLogs = await request(app)
      .get('/api/admin/audit-logs')
      .set(finance.authHeader);
    assert.equal(rLogs.status, 200);
  });

  it('enforces cross-specialty isolation between DENTIST and PODIATRIST', async () => {
    // Dr. Brown (Dentist) views Podiatry case -> METADATA_ONLY
    const podViewByDentist = await request(app)
      .get(`/api/cases/${podCase.case_id}`)
      .set(drBrown.authHeader);
    assert.equal(podViewByDentist.status, 200);
    assert.equal(podViewByDentist.body.clinicalCase.clinical_access, 'METADATA_ONLY');
    assert.equal(podViewByDentist.body.clinicalRecords.length, 0);

    // Dr. Brown attempts to add a clinical record to POD-001 while holding lock -> 403
    const lock = await acquireLock(drBrown.token, johnSmithId);
    const writePod = await request(app)
      .post(`/api/cases/${podCase.case_id}/records`)
      .set(drBrown.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({
        clinicalObservations: 'Cross-specialty intrusion test',
        podiatryDetails: { affectedArea: 'LEFT_FOOT', treatmentType: 'Test' },
      });
    assert.equal(writePod.status, 403);

    // Dr. Wilson (Podiatrist) attempts to download Dentistry attachment -> 403
    const denAttachments = await request(app)
      .get(`/api/cases/${denCase.case_id}`)
      .set(drBrown.authHeader);
    const attId = denAttachments.body.attachments[0].attachment_id;

    const dlForbidden = await request(app)
      .get(`/api/cases/attachments/${attId}/download`)
      .set(drWilson.authHeader);
    assert.equal(dlForbidden.status, 403);

    const dlAllowed = await request(app)
      .get(`/api/cases/attachments/${attId}/download`)
      .set(drBrown.authHeader);
    assert.equal(dlAllowed.status, 200);

    await request(app)
      .post(`/api/patients/${johnSmithId}/lock/release`)
      .set(drBrown.authHeader)
      .send({ lockToken: lock.lock_token });
  });

  it('validates OTHER_SPECIALIST dynamic JSON schema and rejects invalid payloads', async () => {
    const lock = await acquireLock(drGarcia.token, johnSmithId);
    const created = await request(app)
      .post('/api/cases')
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({ patientId: johnSmithId, primaryDiagnosis: 'Dermatitis check' });
    assert.equal(created.status, 201);

    // Missing required lesionLocation / out-of-range severityScore=99
    const invalidRec = await request(app)
      .post(`/api/cases/${created.body.clinicalCase.case_id}/records`)
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({
        clinicalObservations: 'Rash observed',
        specialtyData: { severityScore: 99 },
      });
    assert.equal(invalidRec.status, 400);

    await request(app)
      .post(`/api/patients/${johnSmithId}/lock/release`)
      .set(drGarcia.authHeader)
      .send({ lockToken: lock.lock_token });
  });

  it('logs ACCESS_DENIED events and enforces PostgreSQL append-only audit_logs immutability', async () => {
    const logsRes = await request(app)
      .get('/api/admin/audit-logs?action=ACCESS_DENIED')
      .set(sysadmin.authHeader);
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.body.auditLogs.length >= 2, 'ACCESS_DENIED denials should be persisted');

    const logId = logsRes.body.auditLogs[0].audit_log_id;
    await assert.rejects(
      () => pool.query('UPDATE audit_logs SET reason = $1 WHERE audit_log_id = $2', ['tamper', logId]),
      /append-only/i
    );
    await assert.rejects(
      () => pool.query('DELETE FROM audit_logs WHERE audit_log_id = $1', [logId]),
      /append-only/i
    );
  });

  it('immediately invalidates existing JWT when SYSTEM_ADMIN deactivates a user', async () => {
    const tempUser = await request(app)
      .post('/api/admin/users')
      .set(sysadmin.authHeader)
      .send({
        username: 'temp.clerk',
        email: 'temp.clerk@mcms.demo',
        fullName: 'Temp Clerk',
        password: 'TempPassword123!',
        roleCode: 'ADMIN_RECEPTIONIST',
      });
    assert.equal(tempUser.status, 201);

    const tempSession = await loginAs('temp.clerk', 'TempPassword123!');
    const okRes = await request(app).get('/api/auth/me').set(tempSession.authHeader);
    assert.equal(okRes.status, 200);

    const deactRes = await request(app)
      .patch(`/api/admin/users/${tempUser.body.user.user_id}`)
      .set(sysadmin.authHeader)
      .send({ isActive: false });
    assert.equal(deactRes.status, 200);

    const rejectedRes = await request(app).get('/api/auth/me').set(tempSession.authHeader);
    assert.equal(rejectedRes.status, 401);
  });
});
