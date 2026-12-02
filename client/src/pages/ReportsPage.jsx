import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiRequest, formatDate, formatDateTime, formatEuro } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

function exportCsv(filename, rows) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? '')).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const [tab, setTab] = useState('patient-financial');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    apiRequest(`/reports/${tab}`)
      .then((res) => setRows(res.rows || []))
      .catch((err) => setError(err.message));
  }, [tab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Operational & Financial Reports</h1>
          <p className="text-sm text-slate-500">Exportable summaries across patient billing, variance audits, specialist payouts, and schedules.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => exportCsv(`mcms-${tab}.csv`, rows)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium hover:bg-slate-50">
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button type="button" onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium hover:bg-slate-50">
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { id: 'patient-financial', label: 'Patient Financial Summary' },
          { id: 'case-audits', label: 'Case Variance & Audits' },
          { id: 'specialist-payments', label: 'Specialist Payments' },
          { id: 'appointments', label: 'Appointment Schedule' },
        ].map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium ${tab === t.id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-sm">{error}</div>}

      <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
        {tab === 'patient-financial' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Patient</th>
                <th className="px-4 py-2.5">Approved Budget</th>
                <th className="px-4 py-2.5">Estimated</th>
                <th className="px-4 py-2.5">Actual</th>
                <th className="px-4 py-2.5">Remaining Budget</th>
                <th className="px-4 py-2.5">Invoiced</th>
                <th className="px-4 py-2.5">Paid</th>
                <th className="px-4 py-2.5">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.patient_id}>
                  <td className="px-4 py-2.5 font-mono font-semibold">{r.patient_code}</td>
                  <td className="px-4 py-2.5">{r.patient_name}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.approved_patient_budget)}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.total_estimated_cost)}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.total_actual_cost)}</td>
                  <td className="px-4 py-2.5 font-semibold text-emerald-700">{formatEuro(r.remaining_budget)}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.total_invoiced)}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.total_amount_paid)}</td>
                  <td className="px-4 py-2.5 font-semibold text-amber-700">{formatEuro(r.outstanding_balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'case-audits' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Case</th>
                <th className="px-4 py-2.5">Patient</th>
                <th className="px-4 py-2.5">Specialty</th>
                <th className="px-4 py-2.5">Specialist</th>
                <th className="px-4 py-2.5">Estimated</th>
                <th className="px-4 py-2.5">Actual</th>
                <th className="px-4 py-2.5">Variance</th>
                <th className="px-4 py-2.5">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.case_id}>
                  <td className="px-4 py-2.5 font-mono font-semibold">{r.case_code}</td>
                  <td className="px-4 py-2.5">{r.patient_name}</td>
                  <td className="px-4 py-2.5">{r.specialty_name}</td>
                  <td className="px-4 py-2.5">{r.specialist_name}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.estimated_cost)}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.actual_cost)}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.cost_variance)}</td>
                  <td className="px-4 py-2.5">{r.audit_code ? `${r.audit_code} (${r.audit_status})` : 'Pending'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'specialist-payments' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Payment #</th>
                <th className="px-4 py-2.5">Specialist</th>
                <th className="px-4 py-2.5">Specialty</th>
                <th className="px-4 py-2.5">Case / Audit</th>
                <th className="px-4 py-2.5">Actual Base</th>
                <th className="px-4 py-2.5">Payout</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.specialist_payment_id}>
                  <td className="px-4 py-2.5 font-mono font-bold">{r.payment_code}</td>
                  <td className="px-4 py-2.5">{r.specialist_name}</td>
                  <td className="px-4 py-2.5">{r.specialty_name}</td>
                  <td className="px-4 py-2.5">{r.case_code} / {r.audit_code}</td>
                  <td className="px-4 py-2.5">{formatEuro(r.base_actual_cost)}</td>
                  <td className="px-4 py-2.5 font-bold text-emerald-700">{formatEuro(r.calculated_amount)}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'appointments' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Start</th>
                <th className="px-4 py-2.5">Patient</th>
                <th className="px-4 py-2.5">Specialty</th>
                <th className="px-4 py-2.5">Specialist</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.appointment_id}>
                  <td className="px-4 py-2.5 font-mono font-semibold">{r.appointment_code}</td>
                  <td className="px-4 py-2.5">{formatDateTime(r.scheduled_start)}</td>
                  <td className="px-4 py-2.5">{r.patient_name}</td>
                  <td className="px-4 py-2.5">{r.specialty_name}</td>
                  <td className="px-4 py-2.5">{r.specialist_name}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
