import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetAndSeed, loginAs, acquireLock, patientIdByCode } from './helpers.js';

describe('Patient record locks', () => {
  before(async () => { await resetAndSeed(); });
  after(async () => { await pool.end(); });

  it('enforces single-writer lock, read-only GET, request access, and versioned write', async () => {
    const brown = await loginAs('dr.brown');
    const wilson = await loginAs('dr.wilson');
    const patientId = await patientIdByCode('PAT-0001');

    const lock = await acquireLock(brown.token, patientId);
    assert.ok(lock.lockToken);

    const blocked = await request(app).post(`/api/patients/${patientId}/lock/acquire`).set(wilson.authHeader).send({});
    assert.equal(blocked.status, 423);
    assert.ok(blocked.body.error.details.nextSteps);

    const read = await request(app).get(`/api/patients/${patientId}`).set(wilson.authHeader);
    assert.equal(read.status, 200);
    assert.equal(read.body.lock.isLocked, true);
    assert.equal(read.body.lockPolicy.readOnlyWhileLocked, true);

    const reqAccess = await request(app).post(`/api/patients/${patientId}/lock/request`).set(wilson.authHeader)
      .send({ note: 'Need podiatry edit' });
    assert.equal(reqAccess.status, 201);

    const noToken = await request(app).put(`/api/patients/${patientId}`).set(brown.authHeader)
      .send({ phone: '+34 600 111 111', version: read.body.patient.version });
    assert.equal(noToken.status, 423);

    const ok = await request(app).put(`/api/patients/${patientId}`).set(brown.authHeader)
      .set('X-Lock-Token', lock.lockToken)
      .send({ phone: '+34 600 111 111', version: read.body.patient.version });
    assert.equal(ok.status, 200);

    const stale = await request(app).put(`/api/patients/${patientId}`).set(brown.authHeader)
      .set('X-Lock-Token', lock.lockToken)
      .send({ phone: '+34 600 222 222', version: read.body.patient.version });
    assert.equal(stale.status, 409);

    const release = await request(app).post(`/api/patients/${patientId}/lock/release`)
      .set(brown.authHeader).set('X-Lock-Token', lock.lockToken).send({ lockToken: lock.lockToken });
    assert.equal(release.status, 200);

    const wilsonLock = await acquireLock(wilson.token, patientId);
    assert.ok(wilsonLock.lockToken);
  });

  it('auto-expires stale leases', async () => {
    const brown = await loginAs('dr.brown');
    const wilson = await loginAs('dr.wilson');
    const patientId = await patientIdByCode('PAT-0003');
    const lock = await acquireLock(brown.token, patientId);
    await pool.query(
      `UPDATE record_locks SET locked_at = now() - interval '20 minutes', expires_at = now() - interval '1 minute'
       WHERE lock_token = $1`,
      [lock.lockToken]
    );
    const takeover = await acquireLock(wilson.token, patientId);
    assert.ok(takeover.lockToken);
    assert.notEqual(takeover.lockToken, lock.lockToken);
  });

  it('renews lock for the same holder', async () => {
    const brown = await loginAs('dr.brown');
    const patientId = await patientIdByCode('PAT-0002');
    const first = await acquireLock(brown.token, patientId);
    const second = await request(app).post(`/api/patients/${patientId}/lock/acquire`).set(brown.authHeader).send({});
    assert.equal(second.status, 200);
    assert.equal(second.body.renewed, true);
    assert.equal(second.body.lock.lockToken, first.lockToken);
  });
});
