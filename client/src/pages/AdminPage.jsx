import React, { useEffect, useState } from 'react';
import { Shield, Sliders, FileText, Users } from 'lucide-react';
import { apiRequest, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function AdminPage({ user }) {
  const isSysAdmin = user.roleCode === 'SYSTEM_ADMIN';
  const [tab, setTab] = useState(isSysAdmin ? 'users' : 'audit');
  const [users, setUsers] = useState([]);
  const [specialties, setSpecialties] = useState([]);
  const [settings, setSettings] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [newUser, setNewUser] = useState({
    username: '', email: '', fullName: '', password: '', roleCode: 'ADMIN_RECEPTIONIST', specialtyId: '',
  });
  const [leaseMinutes, setLeaseMinutes] = useState('15');

  const loadData = async () => {
    setError('');
    try {
      const logRes = await apiRequest('/admin/audit-logs?limit=100');
      setAuditLogs(logRes.auditLogs);

      if (isSysAdmin) {
        const [uRes, spRes, stRes] = await Promise.all([
          apiRequest('/admin/users'),
          apiRequest('/specialties'),
          apiRequest('/admin/settings'),
        ]);
        setUsers(uRes.users);
        setSpecialties(spRes.specialties);
        setSettings(stRes.settings);
        const lease = stRes.settings.find((s) => s.setting_key === 'record_lock_lease_minutes');
        if (lease?.setting_value !== undefined && lease?.setting_value !== null) {
          const val = typeof lease.setting_value === 'object' ? lease.setting_value.minutes : lease.setting_value;
          if (val) setLeaseMinutes(String(val));
        }
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, [user.userId]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/users', {
        method: 'POST',
        body: {
          ...newUser,
          specialtyId: newUser.specialtyId ? Number(newUser.specialtyId) : null,
        },
      });
      setNewUser({ username: '', email: '', fullName: '', password: '', roleCode: 'ADMIN_RECEPTIONIST', specialtyId: '' });
      setNotice('User created cleanly.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleUser = async (u) => {
    setError('');
    try {
      await apiRequest(`/admin/users/${u.user_id}`, {
        method: 'PATCH',
        body: { isActive: !u.is_active },
      });
      setNotice(`User ${u.username} ${!u.is_active ? 'activated' : 'deactivated'}.`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpdateLease = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/admin/settings/record_lock_lease_minutes', {
        method: 'PATCH',
        body: { settingValue: Number(leaseMinutes) },
      });
      setNotice(`Lock lease duration updated to ${leaseMinutes} minutes.`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {isSysAdmin ? 'System Administration & Audit Logs' : 'Financial Audit Log'}
        </h1>
        <p className="text-sm text-slate-500">
          {isSysAdmin
            ? 'Manage user accounts, 6-role RBAC assignments, specialty templates, lock lease settings, and immutable audit trails.'
            : 'Immutable financial and clinical-budget audit trail.'}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {isSysAdmin && (
          <>
            <button type="button" onClick={() => setTab('users')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium ${tab === 'users' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
              <Users className="w-4 h-4" /> Users & Roles
            </button>
            <button type="button" onClick={() => setTab('specialties')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium ${tab === 'specialties' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
              <Shield className="w-4 h-4" /> Specialties & Schemas
            </button>
            <button type="button" onClick={() => setTab('settings')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium ${tab === 'settings' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
              <Sliders className="w-4 h-4" /> System Settings
            </button>
          </>
        )}
        <button type="button" onClick={() => setTab('audit')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium ${tab === 'audit' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}>
          <FileText className="w-4 h-4" /> Immutable Audit Log
        </button>
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>}
      {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}

      {tab === 'users' && isSysAdmin && (
        <div className="space-y-5">
          <form onSubmit={handleCreateUser} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-sm">
            <h2 className="font-semibold text-sm text-slate-900">Create Staff User</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input required placeholder="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              <input required type="email" placeholder="Email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              <input required placeholder="Full Name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              <input required minLength={8} type="password" placeholder="Password (min 8)" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              <select value={newUser.roleCode} onChange={(e) => setNewUser({ ...newUser, roleCode: e.target.value })}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                <option value="ADMIN_RECEPTIONIST">Administrator / Receptionist</option>
                <option value="DENTIST">Dentist</option>
                <option value="PODIATRIST">Podiatrist</option>
                <option value="OTHER_SPECIALIST">Other Specialist</option>
                <option value="FINANCE_ACCOUNTANT">Finance / Accountant</option>
                <option value="SYSTEM_ADMIN">System Administrator</option>
              </select>
              {['DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST'].includes(newUser.roleCode) && (
                <select required value={newUser.specialtyId} onChange={(e) => setNewUser({ ...newUser, specialtyId: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm">
                  <option value="">Select specialty...</option>
                  {specialties.map((s) => <option key={s.specialty_id} value={s.specialty_id}>{s.name}</option>)}
                </select>
              )}
            </div>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Create User</button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Username</th>
                  <th className="px-4 py-2.5">Full Name</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Specialty</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.user_id}>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold">{u.username}</td>
                    <td className="px-4 py-2.5">{u.full_name}</td>
                    <td className="px-4 py-2.5 text-xs">{u.role_name}</td>
                    <td className="px-4 py-2.5 text-xs">{u.specialty_name || '—'}</td>
                    <td className="px-4 py-2.5">{u.is_active ? 'Active' : 'Inactive'}</td>
                    <td className="px-4 py-2.5">
                      {u.user_id !== user.userId && (
                        <button type="button" onClick={() => handleToggleUser(u)}
                          className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50">
                          {u.is_active ? 'Deactivate' : 'Activate'}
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

      {tab === 'specialties' && isSysAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {specialties.map((s) => (
            <div key={s.specialty_id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-900">{s.name}</span>
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100">{s.code}</span>
              </div>
              <div className="text-xs text-slate-500">
                Clinical Template: <span className="font-semibold text-slate-700">{s.clinical_template_key}</span>
              </div>
              <pre className="text-[11px] bg-slate-50 p-2 rounded border border-slate-200 overflow-x-auto max-h-40">
                {JSON.stringify(s.clinical_template_schema, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}

      {tab === 'settings' && isSysAdmin && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <form onSubmit={handleUpdateLease} className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Record Lock Lease Duration (Minutes)</label>
              <input type="number" min="1" max="120" value={leaseMinutes} onChange={(e) => setLeaseMinutes(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm w-36" />
            </div>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              Update Lease Policy
            </button>
          </form>
          <div className="text-xs text-slate-500">
            All settings in DB: {settings.map((s) => `${s.setting_key}=${JSON.stringify(s.setting_value)}`).join(' · ')}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-sm">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entity</th>
                <th className="px-4 py-2.5">Reason / Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((l) => (
                <tr key={l.audit_log_id}>
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDateTime(l.occurred_at)}</td>
                  <td className="px-4 py-2.5 text-xs">{l.actor_name || l.actor_username || 'System'} ({l.actor_role || 'SYSTEM'})</td>
                  <td className="px-4 py-2.5"><StatusBadge status={l.action} /></td>
                  <td className="px-4 py-2.5 font-mono text-xs">{l.entity_type}:{l.entity_id}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{l.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
