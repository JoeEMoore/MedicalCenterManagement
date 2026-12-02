import React, { useEffect, useState } from 'react';
import {
  Users,
  Calendar,
  BriefcaseMedical,
  CreditCard,
  AlertTriangle,
  Lock,
  ClipboardCheck,
} from 'lucide-react';
import { apiRequest, formatDateTime, formatEuro } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function DashboardPage({ user, onNavigatePatient }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/dashboard')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) {
    return <div className="p-4 rounded-lg bg-rose-50 text-rose-700 text-sm">{error}</div>;
  }
  if (!data) {
    return <div className="p-8 text-sm text-slate-500">Loading dashboard...</div>;
  }

  const { kpis, todaysAppointments, pendingAuditQueue, budgetAlerts, activeLocks } = data;

  const cards = [
    {
      label: 'Registered Patients',
      value: kpis.registered_patients,
      icon: Users,
      color: 'text-blue-600 bg-blue-50',
    },
    {
      label: "Today's Appointments",
      value: kpis.todays_appointments,
      icon: Calendar,
      color: 'text-indigo-600 bg-indigo-50',
    },
    {
      label: 'Active Cases',
      value: kpis.active_cases,
      icon: BriefcaseMedical,
      color: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Outstanding Payments',
      value: formatEuro(kpis.total_outstanding_payments),
      icon: CreditCard,
      color: 'text-amber-600 bg-amber-50',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Operations Dashboard</h1>
        <p className="text-sm text-slate-500">
          Signed in as <span className="font-medium text-slate-700">{user.fullName}</span> ({user.roleName})
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-4 shadow-sm">
              <div className={`p-3 rounded-xl ${c.color}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">{c.label}</div>
                <div className="text-2xl font-bold text-slate-900">{c.value}</div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900 text-sm flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" /> Today&apos;s Schedule
            </h2>
            <span className="text-xs text-slate-500">{todaysAppointments.length} visit(s)</span>
          </div>
          <div className="divide-y divide-slate-100">
            {todaysAppointments.length === 0 ? (
              <div className="p-5 text-sm text-slate-500">No appointments scheduled for today.</div>
            ) : (
              todaysAppointments.map((apt) => (
                <div key={apt.appointment_id} className="px-5 py-3 flex items-center justify-between hover:bg-slate-50">
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      <button
                        type="button"
                        onClick={() => onNavigatePatient(apt.patient_id)}
                        className="text-blue-600 hover:underline font-semibold"
                      >
                        {apt.patient_name}
                      </button>{' '}
                      <span className="text-xs text-slate-400">({apt.patient_code})</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {new Date(apt.scheduled_start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                      {' · '}
                      {apt.specialty_name} ({apt.specialist_name})
                      {apt.room_name ? ` · ${apt.room_name}` : ''}
                    </div>
                  </div>
                  <StatusBadge status={apt.status} />
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900 text-sm flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-600" /> Active Patient Record Locks
            </h2>
            <span className="text-xs text-slate-500">{activeLocks.length} active</span>
          </div>
          <div className="divide-y divide-slate-100">
            {activeLocks.length === 0 ? (
              <div className="p-5 text-sm text-slate-500">No patient records are currently locked for editing.</div>
            ) : (
              activeLocks.map((lk) => (
                <div key={lk.lock_id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <button
                      type="button"
                      onClick={() => onNavigatePatient(lk.patient_id)}
                      className="text-sm font-semibold text-blue-600 hover:underline"
                    >
                      {lk.patient_name} ({lk.patient_code})
                    </button>
                    <div className="text-xs text-slate-500">
                      Locked by <span className="font-medium text-slate-700">{lk.locked_by_name}</span> · Expires {formatDateTime(lk.expires_at)}
                    </div>
                  </div>
                  <StatusBadge status="ACTIVE" />
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900 text-sm flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-teal-600" /> Pending Financial Audit Queue
            </h2>
            <span className="text-xs text-slate-500">{pendingAuditQueue.length} case(s)</span>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingAuditQueue.length === 0 ? (
              <div className="p-5 text-sm text-slate-500">No completed cases awaiting audit.</div>
            ) : (
              pendingAuditQueue.map((c) => (
                <div key={c.case_id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      {c.case_code} — {c.patient_name} ({c.patient_code})
                    </div>
                    <div className="text-xs text-slate-500">
                      {c.specialty_name} · Est {formatEuro(c.estimated_cost)} / Act {formatEuro(c.actual_cost)}
                    </div>
                  </div>
                  <StatusBadge status={c.status} />
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" /> Budget Overrun Alerts
            </h2>
            <span className="text-xs text-slate-500">{budgetAlerts.length} alert(s)</span>
          </div>
          <div className="divide-y divide-slate-100">
            {budgetAlerts.length === 0 ? (
              <div className="p-5 text-sm text-slate-500">No unapproved over-budget treatment plans.</div>
            ) : (
              budgetAlerts.map((b) => (
                <div key={b.plan_id} className="px-5 py-3 flex items-center justify-between">
                  <div>
                    <button
                      type="button"
                      onClick={() => onNavigatePatient(b.patient_id)}
                      className="text-sm font-semibold text-rose-700 hover:underline"
                    >
                      {b.case_code} — {b.patient_name}
                    </button>
                    <div className="text-xs text-slate-500">
                      Proposed estimate {formatEuro(b.estimated_cost)} exceeded budget limit
                    </div>
                  </div>
                  <StatusBadge status={b.approval_status} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
