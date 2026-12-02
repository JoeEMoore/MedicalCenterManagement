import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app, pool, resetAndSeed, loginAs, acquireLock } from './helpers.js';

describe('Financial Calculations, Budget Overruns, Case Audits & Specialist Payments', () => {
  let finance;
  let drBrown;
  let drWilson;
  let drGarcia;
  let johnSmithId;
  let johnCases;

  before(async () => {
    await resetAndSeed();
    finance = await loginAs('finance');
    drBrown = await loginAs('dr.brown');
    drWilson = await loginAs('dr.wilson');
    drGarcia = await loginAs('dr.garcia');

    const patRes = await request(app)
      .get('/api/patients?q=PAT-0001')
      .set(finance.authHeader);
    assert.equal(patRes.status, 200);
    johnSmithId = patRes.body.patients[0].patient_id;

    const detailRes = await request(app)
      .get(`/api/patients/${johnSmithId}`)
      .set(finance.authHeader);
    assert.equal(detailRes.status, 200);
    johnCases = detailRes.body.cases;
  });

  after(async () => {
    await pool.end();
  });

  it('verifies John Smith (PAT-0001) consolidated financial summary matches Appendix E/F', async () => {
    const res = await request(app)
      .get(`/api/finance/patients/${johnSmithId}/summary`)
      .set(finance.authHeader);

    assert.equal(res.status, 200);
    const s = res.body.summary;
    assert.equal(Number(s.approved_patient_budget), 500);
    assert.equal(Number(s.total_estimated_cost), 340);
    assert.equal(Number(s.total_actual_cost), 300);
    assert.equal(Number(s.remaining_budget), 200);
    assert.equal(Number(s.total_invoiced), 300);
    assert.equal(Number(s.total_amount_paid), 250);
    assert.equal(Number(s.outstanding_balance), 50);
  });

  it('verifies seeded 60% specialist payments (€108 for Dr. Brown, €72 for Dr. Wilson)', async () => {
    const res = await request(app)
      .get('/api/finance/specialist-payments')
      .set(finance.authHeader);

    assert.equal(res.status, 200);
    const pay1 = res.body.specialistPayments.find((p) => p.case_code === 'DEN-001');
    const pay2 = res.body.specialistPayments.find((p) => p.case_code === 'POD-001');

    assert.ok(pay1, 'PAY-001 for DEN-001 should exist');
    assert.equal(Number(pay1.eligible_amount), 180);
    assert.equal(Number(pay1.applied_rate), 60);
    assert.equal(Number(pay1.calculated_amount), 108);
    assert.equal(pay1.status, 'APPROVED');

    assert.ok(pay2, 'PAY-002 for POD-001 should exist');
    assert.equal(Number(pay2.eligible_amount), 120);
    assert.equal(Number(pay2.applied_rate), 60);
    assert.equal(Number(pay2.calculated_amount), 72);
    assert.equal(pay2.status, 'APPROVED');
  });

  it('blocks duplicate specialist payment calculation on already paid/calculated audited case (409)', async () => {
    const denCase = johnCases.find((c) => c.case_code === 'DEN-001');
    const res = await request(app)
      .post('/api/finance/specialist-payments/calculate')
      .set(finance.authHeader)
      .send({ caseId: denCase.case_id });

    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /already exists/i);
  });

  it('enforces audit gate, variance explanation, budget overrun warning, and configurable payment rules', async () => {
    // 1. Dr. Garcia (Dermatology) acquires lock on John Smith and creates DERM case
    const lock = await acquireLock(drGarcia.token, johnSmithId);

    const caseRes = await request(app)
      .post('/api/cases')
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({
        patientId: johnSmithId,
        primaryDiagnosis: 'Contact dermatitis on forearm',
      });
    assert.equal(caseRes.status, 201);
    const dermCase = caseRes.body.clinicalCase;

    // 2. Add two clinical records (procedures) matching Dermatology JSON schema
    for (const site of ['Left forearm', 'Right wrist']) {
      const recRes = await request(app)
        .post(`/api/cases/${dermCase.case_id}/records`)
        .set(drGarcia.authHeader)
        .set('X-Lock-Token', lock.lock_token)
        .send({
          clinicalObservations: `Localized erythema on ${site}`,
          specialtyData: {
            lesion_location: site,
            fitzpatrick_skin_type: 'II',
            treatment_type: 'Topical corticosteroid therapy',
            dermoscopy_findings: 'Mild eczematous scaling, no atypia',
            follow_up_interval_weeks: 2,
          },
        });
      assert.equal(recRes.status, 201);
    }

    // 3. Add an over-budget treatment plan (€300 actual already spent + €250 estimate = €550 > €500 budget)
    const planRes = await request(app)
      .post(`/api/cases/${dermCase.case_id}/treatment-plans`)
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({
        summary: 'Patch testing and follow-up dermatology consult',
        plannedSessions: 2,
        estimatedCost: 250,
      });
    assert.equal(planRes.status, 201);
    assert.equal(planRes.body.treatmentPlan.budget_overrun_flagged, true);
    assert.equal(planRes.body.treatmentPlan.approval_status, 'PROPOSED');
    assert.equal(planRes.body.budgetWarning.overrun, true);

    // Finance cannot approve an over-budget plan without explicit overrideBudget confirmation (422)
    const blockedApprove = await request(app)
      .patch(`/api/cases/${dermCase.case_id}/treatment-plans/${planRes.body.treatmentPlan.plan_id}/approve`)
      .set(finance.authHeader)
      .send({ approvalStatus: 'APPROVED' });
    assert.equal(blockedApprove.status, 422);

    // Finance explicitly approves the over-budget plan with overrideBudget=true
    const approvePlan = await request(app)
      .patch(`/api/cases/${dermCase.case_id}/treatment-plans/${planRes.body.treatmentPlan.plan_id}/approve`)
      .set(finance.authHeader)
      .send({ approvalStatus: 'APPROVED', overrideBudget: true });
    assert.equal(approvePlan.status, 200);
    assert.equal(approvePlan.body.treatmentPlan.approval_status, 'APPROVED');

    // 4. Attempting to record an actual cost that differs from €250 estimate without varianceReason fails (400)
    const badActual = await request(app)
      .post(`/api/cases/${dermCase.case_id}/actual-costs`)
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({
        description: 'Delivered dermatology patch test',
        actualAmount: 220,
      });
    assert.equal(badActual.status, 400);
    assert.match(badActual.body.error.message, /varianceReason/i);

    // 5. Recording actual cost WITH varianceReason succeeds
    const goodActual = await request(app)
      .post(`/api/cases/${dermCase.case_id}/actual-costs`)
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({
        description: 'Delivered dermatology patch test',
        actualAmount: 220,
        varianceReason: 'Second follow-up visit unnecessary after rapid improvement',
      });
    assert.equal(goodActual.status, 201);

    // 6. Attempting specialist payment calculation BEFORE case completion & audit fails (422)
    const unreadyPay = await request(app)
      .post('/api/finance/specialist-payments/calculate')
      .set(finance.authHeader)
      .send({ caseId: dermCase.case_id });
    assert.equal(unreadyPay.status, 422);

    // 7. Complete case, release lock, still cannot calculate payout before audit (422)
    const latestCaseRes = await request(app)
      .get(`/api/cases/${dermCase.case_id}`)
      .set(drGarcia.authHeader);
    assert.equal(latestCaseRes.status, 200);

    const completeRes = await request(app)
      .patch(`/api/cases/${dermCase.case_id}`)
      .set(drGarcia.authHeader)
      .set('X-Lock-Token', lock.lock_token)
      .send({ version: latestCaseRes.body.clinicalCase.version, status: 'COMPLETED' });
    assert.equal(completeRes.status, 200);

    await request(app)
      .post(`/api/patients/${johnSmithId}/lock/release`)
      .set(drGarcia.authHeader)
      .send({ lockToken: lock.lock_token });

    const unauditedPay = await request(app)
      .post('/api/finance/specialist-payments/calculate')
      .set(finance.authHeader)
      .send({ caseId: dermCase.case_id });
    assert.equal(unauditedPay.status, 422);
    assert.match(unauditedPay.body.error.message, /APPROVED financial audit/i);

    // 8. Configure FIXED_FEE_PER_PROCEDURE (€45 per clinical record) for Dr. Garcia
    const ruleRes = await request(app)
      .post('/api/finance/payment-rules')
      .set(finance.authHeader)
      .send({
        specialistId: drGarcia.user.specialistId,
        calculationType: 'FIXED_FEE_PER_PROCEDURE',
        fixedAmount: 45,
      });
    assert.equal(ruleRes.status, 201);

    // 9. Finance audits the case APPROVED -> now specialist payout calculates 2 procedures * €45 = €90
    const auditRes = await request(app)
      .post('/api/finance/audits')
      .set(finance.authHeader)
      .send({
        caseId: dermCase.case_id,
        auditStatus: 'APPROVED',
        auditNotes: 'Verified dermatology actual cost variance',
      });
    assert.equal(auditRes.status, 201);
    assert.equal(Number(auditRes.body.audit.estimated_cost_snapshot), 250);
    assert.equal(Number(auditRes.body.audit.actual_cost_snapshot), 220);

    const calcRes = await request(app)
      .post('/api/finance/specialist-payments/calculate')
      .set(finance.authHeader)
      .send({ caseId: dermCase.case_id });
    assert.equal(calcRes.status, 201);
    assert.equal(Number(calcRes.body.specialistPayment.calculated_amount), 90);
    assert.equal(calcRes.body.specialistPayment.status, 'CALCULATED');

    // Approve and mark paid
    const approvePay = await request(app)
      .patch(`/api/finance/specialist-payments/${calcRes.body.specialistPayment.payment_id}/approve`)
      .set(finance.authHeader)
      .send({});
    assert.equal(approvePay.status, 200);
    assert.equal(approvePay.body.specialistPayment.status, 'APPROVED');

    const markPaid = await request(app)
      .patch(`/api/finance/specialist-payments/${calcRes.body.specialistPayment.payment_id}/mark-paid`)
      .set(finance.authHeader)
      .send({ paymentReference: 'BANK-2026-99' });
    assert.equal(markPaid.status, 200);
    assert.equal(markPaid.body.specialistPayment.status, 'RECORDED_PAID');
  });

  it('enforces invoice overpayment rejection and updates invoice status on partial & full payment', async () => {
    const invRes = await request(app)
      .post('/api/finance/invoices')
      .set(finance.authHeader)
      .send({
        patientId: johnSmithId,
        totalAmount: 100,
        notes: 'Additional diagnostic lab fee',
      });
    assert.equal(invRes.status, 201);
    const invoice = invRes.body.invoice;
    assert.equal(invoice.status, 'ISSUED');

    // Overpayment > €100 rejected
    const overPay = await request(app)
      .post('/api/finance/transactions')
      .set(finance.authHeader)
      .send({
        patientId: johnSmithId,
        invoiceId: invoice.invoice_id,
        transactionType: 'PAYMENT',
        amount: 120,
        paymentMethod: 'CARD',
      });
    assert.equal(overPay.status, 400);

    // Partial payment €40 -> PARTIALLY_PAID
    const partPay = await request(app)
      .post('/api/finance/transactions')
      .set(finance.authHeader)
      .send({
        patientId: johnSmithId,
        invoiceId: invoice.invoice_id,
        transactionType: 'PAYMENT',
        amount: 40,
        paymentMethod: 'CARD',
      });
    assert.equal(partPay.status, 201);

    // Remaining €60 -> PAID
    const fullPay = await request(app)
      .post('/api/finance/transactions')
      .set(finance.authHeader)
      .send({
        patientId: johnSmithId,
        invoiceId: invoice.invoice_id,
        transactionType: 'PAYMENT',
        amount: 60,
        paymentMethod: 'BANK_TRANSFER',
      });
    assert.equal(fullPay.status, 201);

    const invList = await request(app)
      .get(`/api/finance/invoices?patientId=${johnSmithId}`)
      .set(finance.authHeader);
    const updatedInv = invList.body.invoices.find((i) => i.invoice_id === invoice.invoice_id);
    assert.equal(updatedInv.status, 'PAID');
    assert.equal(Number(updatedInv.amount_paid), 100);
  });
});
