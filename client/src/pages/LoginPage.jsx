import React, { useState } from 'react';
import { ShieldCheck, Stethoscope, Lock } from 'lucide-react';
import { apiRequest, setStoredToken } from '../api.js';

const DEMO_ACCOUNTS = [
  { username: 'receptionist', role: 'Administrator / Receptionist', name: 'Anna Lopez' },
  { username: 'dr.brown', role: 'Dentist (Dentistry)', name: 'Dr. Michael Brown' },
  { username: 'dr.wilson', role: 'Podiatrist (Podiatry)', name: 'Dr. Sarah Wilson' },
  { username: 'dr.garcia', role: 'Other Specialist (Dermatology)', name: 'Dr. Elena Garcia' },
  { username: 'finance', role: 'Finance / Accountant', name: 'Marcus Vance' },
  { username: 'sysadmin', role: 'System Administrator', name: 'Clara Admin' },
];

export function LoginPage({ onLoggedIn }) {
  const [username, setUsername] = useState('receptionist');
  const [password, setPassword] = useState('DemoPass123!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const performLogin = async (u, p) => {
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: { username: u, password: p },
      });
      setStoredToken(data.token);
      onLoggedIn(data.user);
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    performLogin(username, password);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 flex items-center justify-center p-4">
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 bg-white rounded-2xl shadow-2xl overflow-hidden">
        <div className="p-8 bg-slate-900 text-white flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-medium mb-6">
              <Stethoscope className="w-4 h-4" />
              Multi-Specialty Medical Center
            </div>
            <h1 className="text-2xl font-bold tracking-tight mb-3">
              Medical Center Management System
            </h1>
            <p className="text-slate-300 text-sm leading-relaxed mb-6">
              Shared patient identity with specialty-isolated Dentistry, Podiatry, and Dermatology clinical forms,
              database-enforced edit locking, separate budgeting & invoicing, and audit-gated specialist remuneration.
            </p>
            <div className="space-y-3 text-xs text-slate-300">
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <span>Single-writer patient record locks with 15-min lease & read-only concurrency mode</span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>6-role RBAC enforcement & append-only PostgreSQL audit logs</span>
              </div>
            </div>
          </div>
          <div className="mt-8 pt-4 border-t border-slate-800 text-[11px] text-slate-400">
            Educational System — Synthetic demo data only (John Smith scenario seeded).
          </div>
        </div>

        <div className="p-8">
          <h2 className="text-xl font-semibold text-slate-900 mb-1">Sign in</h2>
          <p className="text-xs text-slate-500 mb-5">Enter credentials or select a role account below.</p>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Username or Email</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 text-sm transition disabled:opacity-60"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Quick Demo Login</span>
              <span className="text-[11px] font-mono text-slate-400">Pass: DemoPass123!</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setUsername(acc.username);
                    setPassword('DemoPass123!');
                    performLogin(acc.username, 'DemoPass123!');
                  }}
                  className="text-left p-2 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 transition"
                >
                  <div className="text-xs font-semibold text-slate-800">{acc.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{acc.role}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
