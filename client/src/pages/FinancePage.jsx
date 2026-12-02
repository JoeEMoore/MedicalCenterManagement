import React, { useEffect, useState } from 'react';
import { Receipt, ShieldCheck, Wallet, Plus, CheckCircle2 } from 'lucide-react';
import { apiRequest, formatDate, formatEuro } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function FinancePage({ user }) {
  const [tab, setTab] = useState('invoices');
  const [budgets, setBudgets] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [audits, setAudits] = useState([]);
  const [rules, setRules] = useState([]);
  const [payments, setPayments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [cases, setCases] = useState([]);
  const [specialties, setSpecialties] = useState([]);
  const [specialists, setSpecialists] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Forms
  const [budgetForm, setBudgetForm] = useState({ patientId: '', scope: 'PATIENT', caseId: '', allocatedAmount: '', notes: '', autoApprove: true });
  const [invoiceForm, setInvoiceForm] = useState({ patientId: '', caseId: '', totalAmount: '', dueDate: '', notes: '' });
  const [txForm, setTxForm] = useState({ patientId: '', invoiceId: '', transactionType: 'PAYMENT', amount: '', paymentMethod: 'CARD', referenceCode: '', notes: '' });
  const [auditForm, setAuditForm] = useState({ caseId: '', auditStatus: 'APPROVED', auditNotes: '' });
  const [calcCaseId, setCalcCaseId] = useState('');
  const [ruleForm, setRuleForm] = useState({ specialtyId: '', specialistId: '', calculationType: 'PERCENTAGE_OF_ACTUAL_COST', ratePercentage: '60', fixedAmount: '' });

  const isFinance = user.roleCode === 'FINANCE_ACCOUNTANT';
  const isSpecialist = ['DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST'].includes(user.roleCode);
  const canSeeBilling = isFinance || user.roleCode === 'ADMIN_RECEPTIONIST' || user.roleCode === 'SYSTEM_ADMIN';

  const loadAll = async () => {
    setError('');
    try {
      const [payRes, ruleRes] = await Promise.all([
        apiRequest('/finance/specialist-payments'),
        apiRequest('/finance/payment-rules'),
      ]);
      setPayments(payRes.specialistPayments);
      setRules(ruleRes.paymentRules);

      if (canSeeBilling) {
        const [bRes, iRes, tRes, aRes, pRes, cRes, spRes, drRes] = await Promise.all([
          apiRequest('/finance/budgets'),
          apiRequest('/finance/invoices'),
          apiRequest('/finance/transactions'),
          apiRequest('/finance/audits'),
          apiRequest('/patients'),
          apiRequest('/cases'),
          apiRequest('/specialties'),
          apiRequest('/specialties/directory/specialists'),
        ]);
        setBudgets(bRes.budgets);
        setInvoices(iRes.invoices);
        setTransactions(tRes.transactions);
        setAudits(aRes.audits);
        setPatients(pRes.patients);
        setCases(cRes.cases);
        setSpecialties(spRes.specialties);
        setSpecialists(drRes.specialists);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (isSpecialist) setTab('payments');
    loadAll();
  }, [user.userId]);

  const runAction = async (fn, successMsg) => {
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(successMsg);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateBudget = (e) => {
    e.preventDefault();
    runAction(
      () =>
        apiRequest('/finance/budgets', {
          method: 'POST',
          body: {
            patientId: Number(budgetForm.patientId),
            scope: budgetForm.scope,
            caseId: budgetForm.scope === 'CASE' ? Number(budgetForm.caseId) : null,
            allocatedAmount: Number(budgetForm.allocatedAmount),
            notes: budgetForm.notes || null,
            autoApprove: budgetForm.autoApprove,
          },
        }),
      'Budget saved.'
    );
  };

  const handleCreateInvoice = (e) => {
    e.preventDefault();
    runAction(
      () =>
        apiRequest('/finance/invoices', {
          method: 'POST',
          body: {
            patientId: Number(invoiceForm.patientId),
            caseId: invoiceForm.caseId ? Number(invoiceForm.caseId) : null,
            totalAmount: Number(invoiceForm.totalAmount),
            dueDate: invoiceForm.dueDate || null,
            notes: invoiceForm.notes || null,
          },
        }),
      'Invoice issued.'
    );
  };

  const handleCreateTx = (e) => {
    e.preventDefault();
    runAction(
      () =>
        apiRequest('/finance/transactions', {
          method: 'POST',
          body: {
            patientId: Number(txForm.patientId),
            invoiceId: txForm.invoiceId ? Number(txForm.invoiceId) : null,
            transactionType: txForm.transactionType,
            amount: Number(txForm.amount),
            paymentMethod: txForm.paymentMethod,
            referenceCode: txForm.referenceCode || null,
            notes: txForm.notes || null,
          },
        }),
      'Financial transaction posted.'
    );
  };

  const handleCreateAudit = (e) => {
    e.preventDefault();
    runAction(
      () =>
        apiRequest('/finance/audits', {
          method: 'POST',
          body: {
            caseId: Number(auditForm.caseId),
            auditStatus: auditForm.auditStatus,
            auditNotes: auditForm.auditNotes || null,
          },
        }),
      'Case audit recorded.'
    );
  };

  const handleCalcPayment = (e) => {
    e.preventDefault();
    runAction(
      () =>
        apiRequest('/finance/specialist-payments/calculate', {
          method: 'POST',
          body: { caseId: Number(calcCaseId) },
        }),
      'Specialist payment calculated from active PaymentRule.'
    );
  };

  const handleCreateRule = (e) => {
    e.preventDefault();
    runAction(
      () =>
        apiRequest('/finance/payment-rules', {
          method: 'POST',
          body: {
            specialtyId: ruleForm.specialtyId ? Number(ruleForm.specialtyId) : null,
            specialistId: ruleForm.specialistId ? Number(ruleForm.specialistId) : null,
            calculationType: ruleForm.calculationType,
            ratePercentage: ruleForm.calculationType === 'PERCENTAGE_OF_ACTUAL_COST' ? Number(ruleForm.ratePercentage) : null,
            fixedAmount: ruleForm.calculationType !== 'PERCENTAGE_OF_ACTUAL_COST' ? Number(ruleForm.fixedAmount) : null,
          },
        }),
      'Payment rule added.'
    );
  };

  const tabs = isSpecialist
    ? [
        { id: 'payments', label: 'My Specialist Payments' },
        { id: 'rules', label: 'My Payment Rules' },
      ]
    : [
        { id: 'invoices', label: 'Invoices & Transactions' },
        { id: 'budgets', label: 'Budgets' },
        { id: 'audits', label: 'Case Audits' },
        { id: 'payments', label: 'Specialist Payments' },
        { id: 'rules', label: 'Payment Rules' },
      ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Finance, Billing & Audits</h1>
          <p className="text-sm text-slate-500">
            Budgets, invoices, payments, audit-gated specialist payouts, and configurable compensation rules.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition ${
              tab === t.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>}
      {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}

      {/* Invoices & Transactions */}
      {tab === 'invoices' && canSeeBilling && (
        <div className="space-y-5">
          {isFinance && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <form onSubmit={handleCreateInvoice} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-sm">
                <h2 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Receipt className="w-4 h-4 text-blue-600" /> Issue Invoice</h2>
                <div className="grid grid-cols-2 gap-2">
                  <select required value={invoiceForm.patientId} onChange={(e) => setInvoiceForm({ ...invoiceForm, patientId: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                    <option value="">Select patient...</option>
                    {patients.map((p) => <option key={p.patient_id} value={p.patient_id}>{p.patient_code} {p.first_name} {p.last_name}</option>)}
                  </select>
                  <select value={invoiceForm.caseId} onChange={(e) => setInvoiceForm({ ...invoiceForm, caseId: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                    <option value="">Patient-level (optional case)</option>
                    {cases.filter((c) => !invoiceForm.patientId || Number(c.patient_id) === Number(invoiceForm.patientId)).map((c) => (
                      <option key={c.case_id} value={c.case_id}>{c.case_code} ({c.specialty_name})</option>
                    ))}
                  </select>
                  <input type="number" step="0.01" min="0.01" required placeholder="Amount (€)" value={invoiceForm.totalAmount}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, totalAmount: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  <input type="date" value={invoiceForm.dueDate} onChange={(e) => setInvoiceForm({ ...invoiceForm, dueDate: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                </div>
                <input placeholder="Notes" value={invoiceForm.notes} onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Issue Invoice</button>
              </form>

              <form onSubmit={handleCreateTx} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-sm">
                <h2 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Wallet className="w-4 h-4 text-emerald-600" /> Record Payment / Refund</h2>
                <div className="grid grid-cols-2 gap-2">
                  <select required value={txForm.patientId} onChange={(e) => setTxForm({ ...txForm, patientId: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                    <option value="">Select patient...</option>
                    {patients.map((p) => <option key={p.patient_id} value={p.patient_id}>{p.patient_code} {p.first_name} {p.last_name}</option>)}
                  </select>
                  <select value={txForm.invoiceId} onChange={(e) => setTxForm({ ...txForm, invoiceId: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                    <option value="">Select invoice (optional)</option>
                    {invoices.filter((i) => !txForm.patientId || Number(i.patient_id) === Number(txForm.patientId)).map((i) => (
                      <option key={i.invoice_id} value={i.invoice_id}>{i.invoice_number} ({formatEuro(i.total_amount)} - paid {formatEuro(i.amount_paid)})</option>
                    ))}
                  </select>
                  <select value={txForm.transactionType} onChange={(e) => setTxForm({ ...txForm, transactionType: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                    <option value="PAYMENT">Payment</option>
                    <option value="REFUND">Refund</option>
                    <option value="ADJUSTMENT">Adjustment</option>
                  </select>
                  <select value={txForm.paymentMethod} onChange={(e) => setTxForm({ ...txForm, paymentMethod: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CASH">Cash</option>
                    <option value="INSURANCE">Insurance</option>
                  </select>
                  <input type="number" step="0.01" min="0.01" required placeholder="Amount (€)" value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  <input placeholder="Reference code" value={txForm.referenceCode}
                    onChange={(e) => setTxForm({ ...txForm, referenceCode: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                </div>
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold">Post Transaction</button>
              </form>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm">Invoices</div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Patient</th>
                  <th className="px-4 py-2.5">Case</th>
                  <th className="px-4 py-2.5">Issued</th>
                  <th className="px-4 py-2.5">Total</th>
                  <th className="px-4 py-2.5">Paid</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((i) => (
                  <tr key={i.invoice_id}>
                    <td className="px-4 py-2.5 font-mono font-semibold">{i.invoice_number}</td>
                    <td className="px-4 py-2.5">{i.patient_code} · {i.patient_name}</td>
                    <td className="px-4 py-2.5">{i.case_code || 'Patient-level'}</td>
                    <td className="px-4 py-2.5">{formatDate(i.issued_date)}</td>
                    <td className="px-4 py-2.5 font-medium">{formatEuro(i.total_amount)}</td>
                    <td className="px-4 py-2.5">{formatEuro(i.amount_paid)}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={i.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm">Transactions Ledger</div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Patient</th>
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Method</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((t) => (
                  <tr key={t.transaction_id}>
                    <td className="px-4 py-2.5 text-xs">{formatDate(t.transaction_date)}</td>
                    <td className="px-4 py-2.5">{t.patient_code} · {t.patient_name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{t.invoice_number || '—'}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={t.transaction_type} /></td>
                    <td className="px-4 py-2.5 text-xs">{t.payment_method}</td>
                    <td className="px-4 py-2.5 font-semibold">{formatEuro(t.amount)}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{t.reference_code || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Budgets */}
      {tab === 'budgets' && canSeeBilling && (
        <div className="space-y-5">
          <form onSubmit={handleCreateBudget} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-sm">
            <h2 className="font-semibold text-sm text-slate-900">Allocate Patient / Case Budget</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <select required value={budgetForm.patientId} onChange={(e) => setBudgetForm({ ...budgetForm, patientId: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                <option value="">Select patient...</option>
                {patients.map((p) => <option key={p.patient_id} value={p.patient_id}>{p.patient_code} {p.first_name} {p.last_name}</option>)}
              </select>
              <select value={budgetForm.scope} onChange={(e) => setBudgetForm({ ...budgetForm, scope: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                <option value="PATIENT">Patient-level Budget</option>
                <option value="CASE">Case-level Budget</option>
              </select>
              {budgetForm.scope === 'CASE' && (
                <select required value={budgetForm.caseId} onChange={(e) => setBudgetForm({ ...budgetForm, caseId: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="">Select case...</option>
                  {cases.filter((c) => !budgetForm.patientId || Number(c.patient_id) === Number(budgetForm.patientId)).map((c) => (
                    <option key={c.case_id} value={c.case_id}>{c.case_code}</option>
                  ))}
                </select>
              )}
              <input type="number" step="0.01" min="0" required placeholder="Allocated (€)" value={budgetForm.allocatedAmount}
                onChange={(e) => setBudgetForm({ ...budgetForm, allocatedAmount: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
            </div>
            <div className="flex items-center gap-3">
              <input placeholder="Budget notes" value={budgetForm.notes} onChange={(e) => setBudgetForm({ ...budgetForm, notes: e.target.value })}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Save Budget</button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Patient</th>
                  <th className="px-4 py-2.5">Scope</th>
                  <th className="px-4 py-2.5">Allocated</th>
                  <th className="px-4 py-2.5">Approved</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {budgets.map((b) => (
                  <tr key={b.budget_id}>
                    <td className="px-4 py-2.5">{b.patient_code} · {b.patient_name}</td>
                    <td className="px-4 py-2.5">{b.scope} {b.case_code ? `(${b.case_code})` : ''}</td>
                    <td className="px-4 py-2.5">{formatEuro(b.allocated_amount)}</td>
                    <td className="px-4 py-2.5 font-semibold">{formatEuro(b.approved_amount)}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={b.approval_status} /></td>
                    <td className="px-4 py-2.5">
                      {(isFinance || user.roleCode === 'SYSTEM_ADMIN') && b.approval_status === 'PENDING' && (
                        <button type="button" onClick={() => runAction(() => apiRequest(`/finance/budgets/${b.budget_id}/approve`, { method: 'PATCH', body: { approvalStatus: 'APPROVED' } }), 'Budget approved.')}
                          className="text-xs px-2.5 py-1 rounded bg-emerald-600 text-white font-medium">
                          Approve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Case Audits */}
      {tab === 'audits' && canSeeBilling && (
        <div className="space-y-5">
          {isFinance && (
            <form onSubmit={handleCreateAudit} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-sm">
              <h2 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600" /> Audit Completed / Submitted Case
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select required value={auditForm.caseId} onChange={(e) => setAuditForm({ ...auditForm, caseId: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="">Select completed case...</option>
                  {cases.filter((c) => ['COMPLETED', 'SUBMITTED_FOR_AUDIT'].includes(c.status)).map((c) => (
                    <option key={c.case_id} value={c.case_id}>
                      {c.case_code} · {c.patient_code} · Est {formatEuro(c.estimated_cost)} / Act {formatEuro(c.actual_cost)}
                    </option>
                  ))}
                </select>
                <select value={auditForm.auditStatus} onChange={(e) => setAuditForm({ ...auditForm, auditStatus: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="APPROVED">APPROVED (Unlocks Specialist Payment)</option>
                  <option value="REVISION_REQUIRED">REVISION_REQUIRED</option>
                  <option value="REJECTED">REJECTED</option>
                </select>
                <input placeholder="Audit notes" value={auditForm.auditNotes} onChange={(e) => setAuditForm({ ...auditForm, auditNotes: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              </div>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Record Case Audit</button>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Audit Code</th>
                  <th className="px-4 py-2.5">Case / Patient</th>
                  <th className="px-4 py-2.5">Specialist</th>
                  <th className="px-4 py-2.5">Estimated</th>
                  <th className="px-4 py-2.5">Actual</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audits.map((a) => (
                  <tr key={a.case_audit_id}>
                    <td className="px-4 py-2.5 font-mono font-bold">{a.audit_code}</td>
                    <td className="px-4 py-2.5">{a.case_code} · {a.patient_name}</td>
                    <td className="px-4 py-2.5">{a.specialist_name} ({a.specialty_name})</td>
                    <td className="px-4 py-2.5">{formatEuro(a.estimated_cost_snapshot)}</td>
                    <td className="px-4 py-2.5 font-semibold">{formatEuro(a.actual_cost_snapshot)}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={a.audit_status} /></td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{a.audit_notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Specialist Payments */}
      {tab === 'payments' && (
        <div className="space-y-5">
          {isFinance && (
            <form onSubmit={handleCalcPayment} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap gap-3 items-end shadow-sm">
              <div className="flex-1 min-w-[240px]">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Calculate Payment for Audited Case</label>
                <select required value={calcCaseId} onChange={(e) => setCalcCaseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="">Select audited case...</option>
                  {cases.filter((c) => c.status === 'AUDITED').map((c) => (
                    <option key={c.case_id} value={c.case_id}>
                      {c.case_code} · {c.specialist_name} · Actual {formatEuro(c.actual_cost)}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold">
                Calculate Payout
              </button>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Payment #</th>
                  <th className="px-4 py-2.5">Case / Audit</th>
                  <th className="px-4 py-2.5">Specialist</th>
                  <th className="px-4 py-2.5">Actual Base</th>
                  <th className="px-4 py-2.5">Rule Applied</th>
                  <th className="px-4 py-2.5">Payout Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  {isFinance && <th className="px-4 py-2.5">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.payment_id}>
                    <td className="px-4 py-2.5 font-mono font-bold">{p.payment_code}</td>
                    <td className="px-4 py-2.5">{p.case_code} · <span className="font-mono text-xs">{p.audit_code}</span></td>
                    <td className="px-4 py-2.5">{p.specialist_name} ({p.specialty_name})</td>
                    <td className="px-4 py-2.5">{formatEuro(p.eligible_amount)}</td>
                    <td className="px-4 py-2.5 text-xs">
                      {p.calculation_basis === 'PERCENTAGE_OF_ACTUAL_COST' ? `${p.applied_rate}%` : `${formatEuro(p.applied_rate)} (${p.calculation_basis})`}
                    </td>
                    <td className="px-4 py-2.5 font-bold text-emerald-700">{formatEuro(p.calculated_amount)}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={p.status} /></td>
                    {isFinance && (
                      <td className="px-4 py-2.5 space-x-2">
                        {p.status === 'CALCULATED' && (
                          <button type="button" onClick={() => runAction(() => apiRequest(`/finance/specialist-payments/${p.payment_id}/approve`, { method: 'PATCH' }), 'Payment approved.')}
                            className="text-xs px-2.5 py-1 rounded bg-blue-600 text-white font-medium">
                            Approve
                          </button>
                        )}
                        {p.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => {
                              const ref = window.prompt('Enter bank/payroll transfer reference:', `PAYREF-${p.payment_code}`);
                              if (!ref) return;
                              runAction(
                                () => apiRequest(`/finance/specialist-payments/${p.payment_id}/mark-paid`, { method: 'PATCH', body: { paymentReference: ref } }),
                                'Payment recorded as paid.'
                              );
                            }}
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded bg-emerald-600 text-white font-medium"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Mark Paid
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payment Rules */}
      {tab === 'rules' && (
        <div className="space-y-5">
          {(isFinance || user.roleCode === 'SYSTEM_ADMIN') && (
            <form onSubmit={handleCreateRule} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-sm">
              <h2 className="font-semibold text-sm text-slate-900 flex items-center gap-2"><Plus className="w-4 h-4" /> Add Configurable Payment Rule</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <select value={ruleForm.specialtyId} onChange={(e) => setRuleForm({ ...ruleForm, specialtyId: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="">Specialty (or pick specialist)</option>
                  {specialties.map((s) => <option key={s.specialty_id} value={s.specialty_id}>{s.name}</option>)}
                </select>
                <select value={ruleForm.specialistId} onChange={(e) => setRuleForm({ ...ruleForm, specialistId: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="">All in specialty (or specific specialist)</option>
                  {specialists.map((s) => <option key={s.specialist_id} value={s.specialist_id}>{s.full_name}</option>)}
                </select>
                <select value={ruleForm.calculationType} onChange={(e) => setRuleForm({ ...ruleForm, calculationType: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="PERCENTAGE_OF_ACTUAL_COST">% of Actual Cost</option>
                  <option value="FIXED_FEE_PER_CASE">Fixed Fee per Case</option>
                  <option value="FIXED_FEE_PER_PROCEDURE">Fixed Fee per Procedure</option>
                </select>
                {ruleForm.calculationType === 'PERCENTAGE_OF_ACTUAL_COST' ? (
                  <input type="number" step="0.01" min="0" max="100" required placeholder="Rate %" value={ruleForm.ratePercentage}
                    onChange={(e) => setRuleForm({ ...ruleForm, ratePercentage: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                ) : (
                  <input type="number" step="0.01" min="0" required placeholder="Fixed Amount (€)" value={ruleForm.fixedAmount}
                    onChange={(e) => setRuleForm({ ...ruleForm, fixedAmount: e.target.value })}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                )}
              </div>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Save Rule</button>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Scope</th>
                  <th className="px-4 py-2.5">Rule Type</th>
                  <th className="px-4 py-2.5">Value</th>
                  <th className="px-4 py-2.5">Effective From</th>
                  <th className="px-4 py-2.5">Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rules.map((r) => (
                  <tr key={r.payment_rule_id}>
                    <td className="px-4 py-2.5">{r.specialist_name || `Specialty: ${r.specialty_name}`}</td>
                    <td className="px-4 py-2.5 text-xs font-mono">{r.calculation_type}</td>
                    <td className="px-4 py-2.5 font-semibold">
                      {r.rate_percentage !== null ? `${r.rate_percentage}%` : formatEuro(r.fixed_amount)}
                    </td>
                    <td className="px-4 py-2.5 text-xs">{formatDate(r.effective_from)}</td>
                    <td className="px-4 py-2.5">{r.is_active ? 'Active' : 'Inactive'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
