import React, { useEffect, useState } from 'react';
import { CalendarPlus, Send, XCircle, CheckCircle2 } from 'lucide-react';
import { apiRequest, formatDateTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function AppointmentsPage({ user, specialists, rooms, onNavigatePatient }) {
  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    patientId: '',
    specialistId: '',
    roomId: '',
    scheduledStart: '',
    durationMinutes: 45,
    appointmentType: 'Initial consultation',
    channel: 'EMAIL',
    leadTimeMinutes: 1440,
  });

  const canSchedule = ['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(user.roleCode);
  const canUpdateStatus = canSchedule || ['DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST'].includes(user.roleCode);

  const loadData = async () => {
    try {
      const [aptRes, patRes] = await Promise.all([
        apiRequest('/appointments'),
        apiRequest('/patients'),
      ]);
      setAppointments(aptRes.appointments);
      setPatients(patRes.patients);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSchedule = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const isoStart = new Date(form.scheduledStart).toISOString();
      await apiRequest('/appointments', {
        method: 'POST',
        body: {
          patientId: Number(form.patientId),
          specialistId: Number(form.specialistId),
          roomId: form.roomId ? Number(form.roomId) : null,
          scheduledStart: isoStart,
          durationMinutes: Number(form.durationMinutes),
          appointmentType: form.appointmentType,
          status: 'CONFIRMED',
          reminder: {
            channel: form.channel,
            leadTimeMinutes: Number(form.leadTimeMinutes),
          },
        },
      });
      setShowCreate(false);
      setNotice('Appointment scheduled and reminder queued.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleStatusChange = async (appointmentId, status) => {
    setError('');
    try {
      await apiRequest(`/appointments/${appointmentId}`, {
        method: 'PATCH',
        body: { status },
      });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDispatchReminder = async (appointmentId) => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/appointments/${appointmentId}/reminders/dispatch`, {
        method: 'POST',
        body: {},
      });
      setNotice(res.reminders[0]?.provider_response || 'Mock reminder dispatched.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Appointments & Mock Reminders</h1>
          <p className="text-sm text-slate-500">PostgreSQL GiST exclusion constraints prevent specialist and room double-booking.</p>
        </div>
        {canSchedule && (
          <button
            type="button"
            onClick={() => setShowCreate(!showCreate)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            <CalendarPlus className="w-4 h-4" /> Schedule Appointment
          </button>
        )}
      </div>

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>}
      {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}

      {showCreate && canSchedule && (
        <form onSubmit={handleSchedule} className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
          <h2 className="font-semibold text-slate-900">Book Appointment (Appendix B)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Patient *</label>
              <select required value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white">
                <option value="">Select patient...</option>
                {patients.map((p) => (
                  <option key={p.patient_id} value={p.patient_id}>{p.patient_code} — {p.first_name} {p.last_name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Specialist *</label>
              <select required value={form.specialistId} onChange={(e) => setForm({ ...form, specialistId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white">
                <option value="">Select specialist...</option>
                {specialists.map((s) => (
                  <option key={s.specialist_id} value={s.specialist_id}>{s.full_name} ({s.specialty_name})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Room</label>
              <select value={form.roomId} onChange={(e) => setForm({ ...form, roomId: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white">
                <option value="">Optional room...</option>
                {rooms.map((r) => (
                  <option key={r.room_id} value={r.room_id}>{r.room_code} — {r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date & Time *</label>
              <input type="datetime-local" required value={form.scheduledStart} onChange={(e) => setForm({ ...form, scheduledStart: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Duration (mins)</label>
              <input type="number" min="5" max="480" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Appointment Type *</label>
              <input required value={form.appointmentType} onChange={(e) => setForm({ ...form, appointmentType: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reminder Channel</label>
              <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white">
                <option value="EMAIL">EMAIL (Mock)</option>
                <option value="SMS">SMS (Mock)</option>
                <option value="MOCK">SANDBOX MOCK</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Lead Time (minutes before)</label>
              <input type="number" min="0" value={form.leadTimeMinutes} onChange={(e) => setForm({ ...form, leadTimeMinutes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-medium">Confirm Booking</button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Date & Time</th>
              <th className="px-4 py-3">Patient</th>
              <th className="px-4 py-3">Specialist / Dept</th>
              <th className="px-4 py-3">Room</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Reminder</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {appointments.map((a) => {
              const rem = a.reminders?.[0];
              return (
                <tr key={a.appointment_id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">{a.appointment_code}</td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>{formatDateTime(a.scheduled_start)}</div>
                    <div className="text-slate-400">{a.duration_minutes} min · {a.appointment_type}</div>
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => onNavigatePatient(a.patient_id)} className="text-blue-600 hover:underline font-medium">
                      {a.patient_name}
                    </button>
                    <div className="text-xs text-slate-400">{a.patient_code}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-medium text-slate-800">{a.specialist_name}</div>
                    <div className="text-slate-500">{a.specialty_name}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{a.room_name || '—'}</td>
                  <td className="px-4 py-3"><StatusBadge status={a.status} /></td>
                  <td className="px-4 py-3 text-xs">
                    {rem ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span>{rem.channel}</span>
                          <StatusBadge status={rem.delivery_status} />
                        </div>
                        {rem.provider_response && (
                          <div className="text-[11px] text-slate-400 max-w-[200px] truncate" title={rem.provider_response}>
                            {rem.provider_response}
                          </div>
                        )}
                      </div>
                    ) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1">
                    {canSchedule && rem && ['SCHEDULED', 'FAILED'].includes(rem.delivery_status) && (
                      <button
                        type="button"
                        onClick={() => handleDispatchReminder(a.appointment_id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-50 text-sky-700 hover:bg-sky-100 text-xs"
                        title="Send Mock Reminder Now"
                      >
                        <Send className="w-3 h-3" /> Send Mock
                      </button>
                    )}
                    {canUpdateStatus && ['PENDING', 'CONFIRMED'].includes(a.status) && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(a.appointment_id, 'COMPLETED')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs"
                      >
                        <CheckCircle2 className="w-3 h-3" /> Complete
                      </button>
                    )}
                    {canSchedule && ['PENDING', 'CONFIRMED'].includes(a.status) && (
                      <button
                        type="button"
                        onClick={() => handleStatusChange(a.appointment_id, 'CANCELLED')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs"
                      >
                        <XCircle className="w-3 h-3" /> Cancel
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
