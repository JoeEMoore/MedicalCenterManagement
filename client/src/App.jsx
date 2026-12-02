import React, { useEffect, useState } from 'react';
import {
  Activity,
  LayoutDashboard,
  Users,
  Calendar,
  Wallet,
  BarChart3,
  Shield,
  LogOut,
  Repeat,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './api.js';
import { LoginPage } from './pages/LoginPage.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { PatientsPage } from './pages/PatientsPage.jsx';
import { PatientDetailPage } from './pages/PatientDetailPage.jsx';
import { AppointmentsPage } from './pages/AppointmentsPage.jsx';
import { FinancePage } from './pages/FinancePage.jsx';
import { ReportsPage } from './pages/ReportsPage.jsx';
import { AdminPage } from './pages/AdminPage.jsx';

export function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [page, setPage] = useState('dashboard');
  const [selectedPatientId, setSelectedPatientId] = useState(null);
  const [specialties, setSpecialties] = useState([]);
  const [specialists, setSpecialists] = useState([]);
  const [rooms, setRooms] = useState([]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    apiRequest('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      apiRequest('/specialties').catch(() => ({ specialties: [] })),
      apiRequest('/specialties/directory/specialists').catch(() => ({ specialists: [] })),
      apiRequest('/specialties/directory/rooms').catch(() => ({ rooms: [] })),
    ]).then(([sp, dr, rm]) => {
      setSpecialties(sp.specialties || []);
      setSpecialists(dr.specialists || []);
      setRooms(rm.rooms || []);
    });
  }, [user?.userId]);

  const handleLogout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setStoredToken(null);
    setUser(null);
    setSelectedPatientId(null);
    setPage('dashboard');
  };

  if (booting) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500 text-sm">Loading Medical Center Management System...</div>;
  }

  if (!user) {
    return (
      <LoginPage
        onLoggedIn={(loggedInUser) => {
          setUser(loggedInUser);
          setPage('dashboard');
          setSelectedPatientId(null);
        }}
      />
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
    { id: 'patients', label: 'Patients', icon: Users, show: true },
    { id: 'appointments', label: 'Appointments', icon: Calendar, show: user.roleCode !== 'FINANCE_ACCOUNTANT' },
    { id: 'finance', label: 'Finance & Audits', icon: Wallet, show: true },
    {
      id: 'reports',
      label: 'Reports',
      icon: BarChart3,
      show: ['ADMIN_RECEPTIONIST', 'FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'].includes(user.roleCode),
    },
    {
      id: 'admin',
      label: user.roleCode === 'SYSTEM_ADMIN' ? 'Admin & Audit' : 'Audit Logs',
      icon: Shield,
      show: ['SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'].includes(user.roleCode),
    },
  ].filter((n) => n.show);

  const openPatient = (pid) => {
    setSelectedPatientId(pid);
    setPage('patient-detail');
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="p-4 border-b border-slate-800 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-sm leading-tight">Medical Center</div>
            <div className="text-[11px] text-slate-400">Multi-Specialty System</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = page === item.id || (page === 'patient-detail' && item.id === 'patients');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setPage(item.id);
                  if (item.id !== 'patients') setSelectedPatientId(null);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition ${
                  active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div>
            <div className="text-xs font-semibold text-white">{user.fullName}</div>
            <div className="text-[11px] text-blue-300">{user.roleName}</div>
            {user.specialtyName && (
              <div className="text-[11px] text-slate-400">Specialty: {user.specialtyName}</div>
            )}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
          >
            <Repeat className="w-3.5 h-3.5" /> Switch User / <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 md:p-7 overflow-y-auto max-w-7xl w-full mx-auto">
        {page === 'dashboard' && <DashboardPage user={user} onNavigatePatient={openPatient} />}
        {page === 'patients' && (
          <PatientsPage user={user} specialties={specialties} onSelectPatient={openPatient} />
        )}
        {page === 'patient-detail' && selectedPatientId && (
          <PatientDetailPage
            patientId={selectedPatientId}
            user={user}
            onBack={() => {
              setSelectedPatientId(null);
              setPage('patients');
            }}
          />
        )}
        {page === 'appointments' && (
          <AppointmentsPage
            user={user}
            specialists={specialists}
            rooms={rooms}
            onNavigatePatient={openPatient}
          />
        )}
        {page === 'finance' && <FinancePage user={user} />}
        {page === 'reports' && <ReportsPage />}
        {page === 'admin' && <AdminPage user={user} />}
      </main>
    </div>
  );
}
export default App;
