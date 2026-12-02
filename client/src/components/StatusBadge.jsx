import React from 'react';

const STATUS_STYLES = {
  OPEN: 'bg-sky-100 text-sky-800 border-sky-200',
  IN_PROGRESS: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  COMPLETED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  SUBMITTED_FOR_AUDIT: 'bg-amber-100 text-amber-800 border-amber-200',
  AUDITED: 'bg-teal-100 text-teal-800 border-teal-200',
  CLOSED: 'bg-slate-200 text-slate-800 border-slate-300',
  CANCELLED: 'bg-rose-100 text-rose-800 border-rose-200',
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  CONFIRMED: 'bg-blue-100 text-blue-800 border-blue-200',
  MISSED: 'bg-rose-100 text-rose-800 border-rose-200',
  APPROVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PROPOSED: 'bg-amber-100 text-amber-800 border-amber-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',
  REVISION_REQUIRED: 'bg-orange-100 text-orange-800 border-orange-200',
  CALCULATED: 'bg-blue-100 text-blue-800 border-blue-200',
  RECORDED_PAID: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PAID: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PARTIALLY_PAID: 'bg-amber-100 text-amber-800 border-amber-200',
  ISSUED: 'bg-blue-100 text-blue-800 border-blue-200',
  VOID: 'bg-slate-200 text-slate-600 border-slate-300',
  SENT: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  SCHEDULED: 'bg-sky-100 text-sky-800 border-sky-200',
  FAILED: 'bg-rose-100 text-rose-800 border-rose-200',
  ACTIVE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
};

export function StatusBadge({ status }) {
  const cls = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${cls}`}>
      {String(status || '').replace(/_/g, ' ')}
    </span>
  );
}
