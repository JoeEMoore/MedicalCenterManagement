import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetAndSeed, loginAs, caseIdByCode, patientIdByCode } from './helpers.js';

describe('Financial summary & specialist payments', () => {
  before(async () => {
    await resetAndSeed();
  });

  after(async () => {
    await pool.end();
  });

  it('matches John Smith Appendix E totals', async () => {
    const { authHeader } = await loginAs('finance');
    const patientId = await patientIdByCode('PAT-0001');
    const res = await request(app)
      .get(`/api/finance/patients/${patientId}/summary`)
      .set(authHeader);
    assert.equal(res.status, 200);
    const s = res.body.summary;
    assert.equal(Number(s.approved_budget), 500);
    assert.equal(Number(s.total_estimated), 340);
    assert.equal(Number(s.total_actual), 300);
    assert.equal(Number(s.remaining_budget), 200);
    assert.equal(Number(s.total_paid), 250);
    assert.equal(Number(s.outstanding_balance), 50);
  });

  it('seeds 60% specialist payments €108 and €72', async () => {
    const { authHeader } = await loginAs('finance');
    const res = await request(app).get('/api/finance/specialist-payments').set(authHeader);
    assert.equal(res.status, 200);
    const byCode = Object.fromEntries(res.body.payments.map((p) => [p.payment_code, p]));
    assert.equal(Number(byCode['PAY-001'].calculated_amount), 108);
    assert.equal(Number(byCode['PAY-002'].calculated_amount), 72);
    assert.equal(Number(byCode['PAY-001'].rate_percent), 60);
  });

  it('blocks duplicate specialist payment calculation', async () => {
    const { authHeader } = await loginAs('finance');
    const caseId = await caseIdByCode('DEN-001');
    const res = await request(app)
      .post('/api/finance/specialist-payments/calculate')
      .set(authHeader)
      .send({ caseId });
    assert.equal(res.status, 409);
  });

  it('rejects payment exceeding outstanding balance', async () => {
    const { authHeader } = await loginAs('finance');
    const patientId = await patientIdByCode('PAT-0001');
    const caseId = await caseIdByCode('POD-001');
    const res = await request(app)
      .post('/api/finance/transactions')
      .set(authHeader)
      .send({
        patientId,
        caseId,
        transactionType: 'PAYMENT',
        amount: 100,
        paymentMethod: 'CASH',
      });
    assert.equal(res.status, 400);
  });

  it('calculates specialist payment from configurable specialty rate', async () => {
    const { authHeader } = await loginAs('finance');
    // Complete Mary Jones POD-002 with an actual, then calculate
    const caseId = await caseIdByCode('POD-002');
    const patientId = await patientIdByCode('PAT-0002');

    await request(app)
      .post('/api/finance/transactions')
      .set(authHeader)
      .send({ patientId, caseId, transactionType: 'ACTUAL', amount: 100, notes: 'Test actual' });

    await request(app)
      .patch(`/api/cases/${caseId}/status`)
      .set(authHeader)
      .send({ status: 'COMPLETED' });

    const res = await request(app)
      .post('/api/finance/specialist-payments/calculate')
      .set(authHeader)
      .send({ caseId });
    assert.equal(res.status, 201);
    assert.equal(Number(res.body.payment.calculated_amount), 60);
    assert.equal(Number(res.body.payment.rate_percent), 60);
  });
});
