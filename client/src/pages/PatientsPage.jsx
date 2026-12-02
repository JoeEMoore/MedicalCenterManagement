import React, { useEffect, useState } from 'react';
import { Search, UserPlus, Lock } from 'lucide-react';
import { apiRequest, formatDate, formatEuro } from '../api.js';

export function PatientsPage({ user, specialties, onSelectPatient }) {
  const [patients, setPatients] = useState([]);
  const [q, setQ] = useState('');
  const [specialtyId, setSpecialtyId] = useState('');
  const [caseStatus, setCaseStatus] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    phone: '',
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    generalMedicalNotes: '',
    initialBudgetAmount: '',
  });

  const canCreate = ['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(user.roleCode);

  const loadPatients = async () => {
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (specialtyId) params.set('specialtyId', specialtyId);
      if (caseStatus) params.set('caseStatus', caseStatus);
      const data = await apiRequest(`/patients?${params.toString()}`);
      setPatients(data.patients);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadPatients();
  }, [specialtyId, caseStatus]);

  const handleCreate = async (e, confirmDuplicate = false) => {
    e?.preventDefault();
    setError('');
    try {
      const payload = {
        ...form,
        initialBudgetAmount: form.initialBudgetAmount ? Number(form.initialBudgetAmount) : undefined,
        confirmDuplicate,
      };
      const data = await apiRequest('/patients', { method: 'POST', body: payload });
      setShowCreate(false);
      setForm({
        firstName: '', lastName: '', dateOfBirth: '', phone: '', email: '',
        address: '', emergencyContactName: '', emergencyContactPhone: '',
        generalMedicalNotes: '', initialBudgetAmount: '',
      });
      await loadPatients();
      onSelectPatient(data.patient.patient_id);
    } catch (err) {
      if (err.code === 'POTENTIAL_DUPLICATE_PATIENT') {
        if (window.confirm(`${err.message}\n\nProceed anyway?`)) {
          return handleCreate(null, true);
        }
      }
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patients</h1>
          <p className="text-sm text-slate-500">Shared patient registry across all medical center specialties.</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate(!showCreate)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-sm"
          >
            <UserPlus className="w-4 h-4" /> Register Patient
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>
      )}

      {showCreate && canCreate && (
        <form onSubmit={(e) => handleCreate(e, false)} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <h2 className="font-semibold text-slate-900">New Patient Registration (Appendix A)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">First Name *</label>
              <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Last Name *</label>
              <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date of Birth *</label>
              <input type="date" required value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Initial Budget (€)</label>
              <input type="number" min="0" step="0.01" value={form.initialBudgetAmount} onChange={(e) => setForm({ ...form, initialBudgetAmount: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
              <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Emergency Contact</label>
              <input value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                placeholder="Name"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">General Medical Information (Allergies / History)</label>
              <textarea rows="2" value={form.generalMedicalNotes} onChange={(e) => setForm({ ...form, generalMedicalNotes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-medium">Create Patient</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex flex-wrap gap-3 items-center">
        <div className="flex-1 min-w-[220px] relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by PAT-XXXX, name, phone, or email..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadPatients()}
            className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={specialtyId}
          onChange={(e) => setSpecialtyId(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Specialties</option>
          {specialties.map((sp) => (
            <option key={sp.specialty_id} value={sp.specialty_id}>{sp.name}</option>
          ))}
        </select>
        <select
          value={caseStatus}
          onChange={(e) => setCaseStatus(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Case Statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="IN_PROGRESS">IN PROGRESS</option>
          <option value="SUBMITTED_FOR_AUDIT">SUBMITTED FOR AUDIT</option>
          <option value="AUDITED">AUDITED</option>
        </select>
        <button
          type="button"
          onClick={loadPatients}
          className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-medium"
        >
          Search
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
            <tr>
              <th className="px-4 py-3">Patient ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">DOB</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Active Cases</th>
              <th className="px-4 py-3">Remaining Budget</th>
              <th className="px-4 py-3">Outstanding</th>
              <th className="px-4 py-3">Lock Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {patients.map((p) => (
              <tr key={p.patient_id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-mono font-semibold text-slate-900">{p.patient_code}</td>
                <td className="px-4 py-3 font-medium text-slate-900">{p.first_name} {p.last_name}</td>
                <td className="px-4 py-3 text-slate-600">{formatDate(p.date_of_birth)}</td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <div>{p.phone || '—'}</div>
                  <div className="text-slate-400">{p.email || ''}</div>
                </td>
                <td className="px-4 py-3">{p.active_case_count}</td>
                <td className="px-4 py-3 font-medium text-emerald-700">{formatEuro(p.remaining_budget)}</td>
                <td className="px-4 py-3 font-medium text-amber-700">{formatEuro(p.outstanding_balance)}</td>
                <td className="px-4 py-3">
                  {p.active_lock_id ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-900 border border-amber-200">
                      <Lock className="w-3 h-3" /> {p.locked_by_name}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">Available</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onSelectPatient(p.patient_id)}
                    className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium text-xs"
                  >
                    Open Profile
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
