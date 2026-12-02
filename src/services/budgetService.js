export async function evaluateBudgetStatus(client, { patientId, caseId, additionalEstimate = 0, additionalActual = 0 }) {
  const patBudgetRes = await client.query(
    `SELECT COALESCE(SUM(approved_amount), 0.00) AS approved_patient_budget
     FROM budgets
     WHERE patient_id = $1 AND scope = 'PATIENT' AND approval_status = 'APPROVED'`,
    [patientId]
  );
  const approvedPatientBudget = Number(patBudgetRes.rows[0].approved_patient_budget || 0);

  const caseBudgetRes = await client.query(
    `SELECT COALESCE(SUM(approved_amount), 0.00) AS approved_case_budget
     FROM budgets
     WHERE case_id = $1 AND scope = 'CASE' AND approval_status = 'APPROVED'`,
    [caseId]
  );
  const approvedCaseBudget = Number(caseBudgetRes.rows[0].approved_case_budget || 0);

  const caseFinRes = await client.query(
    `SELECT estimated_cost, actual_cost FROM v_case_financial_summary WHERE case_id = $1`,
    [caseId]
  );
  const currentCaseEstimated = Number(caseFinRes.rows[0]?.estimated_cost || 0);
  const currentCaseActual = Number(caseFinRes.rows[0]?.actual_cost || 0);

  const patFinRes = await client.query(
    `SELECT total_estimated_cost, total_actual_cost FROM v_patient_financial_summary WHERE patient_id = $1`,
    [patientId]
  );
  const currentPatEstimated = Number(patFinRes.rows[0]?.total_estimated_cost || 0);
  const currentPatActual = Number(patFinRes.rows[0]?.total_actual_cost || 0);

  const projectedCaseEstimated = currentCaseEstimated + Number(additionalEstimate || 0);
  const projectedCaseActual = currentCaseActual + Number(additionalActual || 0);
  const projectedPatEstimated = currentPatEstimated + Number(additionalEstimate || 0);
  const projectedPatActual = currentPatActual + Number(additionalActual || 0);

  const warnings = [];
  let overrun = false;

  if (approvedCaseBudget > 0) {
    if (projectedCaseEstimated > approvedCaseBudget) {
      overrun = true;
      warnings.push(
        `Case estimated total (€${projectedCaseEstimated.toFixed(2)}) exceeds approved case budget (€${approvedCaseBudget.toFixed(2)}) by €${(projectedCaseEstimated - approvedCaseBudget).toFixed(2)}.`
      );
    }
    if (projectedCaseActual > approvedCaseBudget) {
      overrun = true;
      warnings.push(
        `Case actual total (€${projectedCaseActual.toFixed(2)}) exceeds approved case budget (€${approvedCaseBudget.toFixed(2)}) by €${(projectedCaseActual - approvedCaseBudget).toFixed(2)}.`
      );
    }
  }

  if (approvedPatientBudget > 0) {
    if (projectedPatEstimated > approvedPatientBudget) {
      overrun = true;
      warnings.push(
        `Patient total estimates (€${projectedPatEstimated.toFixed(2)}) exceed approved patient budget (€${approvedPatientBudget.toFixed(2)}) by €${(projectedPatEstimated - approvedPatientBudget).toFixed(2)}.`
      );
    }
    if (projectedPatActual > approvedPatientBudget) {
      overrun = true;
      warnings.push(
        `Patient total actual costs (€${projectedPatActual.toFixed(2)}) exceed approved patient budget (€${approvedPatientBudget.toFixed(2)}) by €${(projectedPatActual - approvedPatientBudget).toFixed(2)}.`
      );
    }
  } else if (approvedCaseBudget === 0) {
    warnings.push('No approved patient or case budget is on file yet; Finance/Administration approval is required.');
    overrun = true;
  }

  return {
    overrun,
    warnings,
    approvedPatientBudget,
    approvedCaseBudget,
    projectedCaseEstimated,
    projectedCaseActual,
    projectedPatEstimated,
    projectedPatActual,
  };
}
