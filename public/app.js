const TOKEN_KEY = 'mcms_token';
const LOCK_KEY = 'mcms_locks';

const state = {
  user: null,
  page: 'patients',
  patients: [],
  patientDetail: null,
  appointments: [],
  payments: [],
  auditLogs: [],
  specialists: [],
  error: null,
  notice: null,
};

function getToken() { return localStorage.getItem(TOKEN_KEY); }
function setToken(t) { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); }

function getLocks() {
  try { return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}'); } catch { return {}; }
}
function setLockToken(patientId, token) {
  const locks = getLocks();
  if (token) locks[patientId] = token; else delete locks[patientId];
  localStorage.setItem(LOCK_KEY, JSON.stringify(locks));
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.lockToken) headers['X-Lock-Token'] = options.lockToken;

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.details = data?.error?.details;
    throw err;
  }
  return data;
}

function money(n) {
  return `€${Number(n || 0).toFixed(2)}`;
}

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

async function login(username, password = 'DemoPass123!') {
  const data = await api('/auth/login', { method: 'POST', body: { username, password } });
  setToken(data.token);
  state.user = data.user;
  state.page = 'patients';
  await refreshPage();
}

async function boot() {
  const token = getToken();
  if (!token) return render();
  try {
    const me = await api('/auth/me');
    state.user = me.user;
    await refreshPage();
  } catch {
    setToken(null);
    render();
  }
}

async function refreshPage() {
  state.error = null;
  try {
    if (state.page === 'patients' && !state.patientDetail) {
      const data = await api('/patients');
      state.patients = data.patients;
    } else if (state.page === 'patient' && state.patientDetail) {
      const id = state.patientDetail.patient.patient_id;
      state.patientDetail = await api(`/patients/${id}`);
    } else if (state.page === 'appointments') {
      const [a, s] = await Promise.all([
        api('/appointments'),
        api('/appointments/directory/specialists'),
      ]);
      state.appointments = a.appointments;
      state.specialists = s.specialists;
    } else if (state.page === 'finance') {
      const [pats, pays] = await Promise.all([
        api('/patients'),
        api('/finance/specialist-payments').catch(() => ({ payments: [] })),
      ]);
      state.patients = pats.patients;
      state.payments = pays.payments || [];
      const john = pats.patients.find((p) => p.patient_code === 'PAT-0001');
      if (john) {
        state.johnFinance = await api(`/finance/patients/${john.patient_id}/summary`);
      }
    } else if (state.page === 'audit') {
      const data = await api('/admin/audit-logs?limit=50');
      state.auditLogs = data.auditLogs;
    }
  } catch (err) {
    state.error = err.message;
  }
  render();
}

function renderLogin() {
  const root = document.getElementById('app');
  root.innerHTML = '';
  const box = el(`
    <div class="login-wrap">
      <h1>Medical Center Management</h1>
      <p>Course demo — password for all accounts: <strong>DemoPass123!</strong></p>
      <div class="field"><label>Username</label><input id="u" value="dr.brown" /></div>
      <div class="field"><label>Password</label><input id="p" type="password" value="DemoPass123!" /></div>
      <button class="primary" id="loginBtn">Sign in</button>
      <div class="demo-grid" id="demos"></div>
      <p class="muted" id="loginErr"></p>
    </div>`);
  root.appendChild(box);
  const demos = [
    ['receptionist', 'Reception'],
    ['dr.brown', 'Dentist'],
    ['dr.wilson', 'Podiatrist'],
    ['finance', 'Finance'],
    ['sysadmin', 'SysAdmin'],
  ];
  const grid = box.querySelector('#demos');
  demos.forEach(([u, label]) => {
    const b = el(`<button type="button">${label}<br><span class="muted">${u}</span></button>`);
    b.onclick = () => login(u).catch((e) => { box.querySelector('#loginErr').textContent = e.message; });
    grid.appendChild(b);
  });
  box.querySelector('#loginBtn').onclick = () => {
    login(box.querySelector('#u').value, box.querySelector('#p').value)
      .catch((e) => { box.querySelector('#loginErr').textContent = e.message; });
  };
}

function navButton(id, label) {
  const b = el(`<button type="button">${label}</button>`);
  if (state.page === id || (id === 'patients' && state.page === 'patient')) b.classList.add('active');
  b.onclick = async () => {
    state.page = id;
    state.patientDetail = null;
    await refreshPage();
  };
  return b;
}

async function openPatient(id) {
  state.page = 'patient';
  state.patientDetail = await api(`/patients/${id}`);
  render();
}

function renderShell(content) {
  const root = document.getElementById('app');
  root.innerHTML = '';
  const shell = el(`<div class="shell"><aside class="sidebar"></aside><main class="main" id="main"></main></div>`);
  const side = shell.querySelector('.sidebar');
  side.appendChild(el(`<h2>MCMS</h2>`));
  side.appendChild(el(`<div class="user">${state.user.fullName}<br>${state.user.role}</div>`));
  const nav = el(`<nav></nav>`);
  nav.appendChild(navButton('patients', 'Patients'));
  if (state.user.role !== 'FINANCE_ACCOUNTANT') nav.appendChild(navButton('appointments', 'Appointments'));
  nav.appendChild(navButton('finance', 'Finance'));
  if (['SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'].includes(state.user.role)) {
    nav.appendChild(navButton('audit', 'Audit log'));
  }
  side.appendChild(nav);
  const logout = el(`<button type="button" style="margin-top:1.5rem">Sign out</button>`);
  logout.onclick = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setToken(null);
    state.user = null;
    render();
  };
  side.appendChild(logout);
  shell.querySelector('#main').appendChild(content);
  if (state.error) {
    shell.querySelector('#main').prepend(el(`<div class="banner error">${state.error}</div>`));
  }
  if (state.notice) {
    shell.querySelector('#main').prepend(el(`<div class="banner lock-free">${state.notice}</div>`));
    state.notice = null;
  }
  root.appendChild(shell);
}

function renderPatients() {
  const panel = el(`<div class="panel"><h3>Patients</h3>
    <div class="row" style="margin-bottom:0.75rem">
      <input id="q" placeholder="Search code / name / email" style="max-width:280px" />
      <button id="search">Search</button>
    </div>
    <table><thead><tr><th>Code</th><th>Name</th><th>DOB</th><th>Contact</th></tr></thead>
    <tbody id="tbody"></tbody></table></div>`);
  const tbody = panel.querySelector('#tbody');
  state.patients.forEach((p) => {
    const tr = el(`<tr>
      <td><a href="#">${p.patient_code}</a></td>
      <td>${p.full_name}</td>
      <td>${String(p.date_of_birth).slice(0, 10)}</td>
      <td>${p.phone || ''} ${p.email || ''}</td>
    </tr>`);
    tr.querySelector('a').onclick = (e) => { e.preventDefault(); openPatient(p.patient_id); };
    tbody.appendChild(tr);
  });
  panel.querySelector('#search').onclick = async () => {
    const q = panel.querySelector('#q').value.trim();
    const data = await api(`/patients?q=${encodeURIComponent(q)}`);
    state.patients = data.patients;
    render();
  };
  renderShell(panel);
}

function renderPatientDetail() {
  const d = state.patientDetail;
  const p = d.patient;
  const lock = d.lock;
  const wrap = el(`<div></div>`);

  let banner;
  if (lock.isLocked) {
    const mine = lock.lockedByUserId === state.user.userId;
    banner = el(`<div class="banner ${mine ? 'lock-free' : 'lock-held'}">
      ${mine
        ? `You hold the edit lock until ${new Date(lock.expiresAt).toLocaleString()}.`
        : `Record locked by ${lock.lockedByName} until ${new Date(lock.expiresAt).toLocaleString()} — read-only.`}
    </div>`);
  } else {
    banner = el(`<div class="banner lock-free">No active lock — acquire a lock before editing.</div>`);
  }
  wrap.appendChild(banner);

  const header = el(`<div class="panel">
    <div class="row" style="justify-content:space-between">
      <div>
        <h3 style="margin:0">${p.full_name} <span class="muted">${p.patient_code}</span></h3>
        <div class="muted">DOB ${String(p.date_of_birth).slice(0, 10)} · ${p.phone || '—'} · ${p.email || '—'}</div>
        <div class="muted">${p.medical_notes || ''}</div>
      </div>
      <div class="row" id="lockActions"></div>
    </div>
  </div>`);
  const actions = header.querySelector('#lockActions');
  const canLock = ['ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'].includes(state.user.role);
  if (canLock && !lock.isLocked) {
    const b = el(`<button class="primary" type="button">Acquire edit lock (15 min)</button>`);
    b.onclick = async () => {
      try {
        const res = await api(`/patients/${p.patient_id}/lock/acquire`, { method: 'POST', body: {} });
        setLockToken(p.patient_id, res.lock.lockToken);
        state.notice = 'Lock acquired.';
        await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    actions.appendChild(b);
  }
  if (canLock && lock.isLocked && lock.lockedByUserId === state.user.userId) {
    const b = el(`<button type="button">Release lock</button>`);
    b.onclick = async () => {
      try {
        const token = getLocks()[p.patient_id] || lock.lockToken;
        await api(`/patients/${p.patient_id}/lock/release`, {
          method: 'POST',
          lockToken: token,
          body: { lockToken: token },
        });
        setLockToken(p.patient_id, null);
        state.notice = 'Lock released.';
        await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    actions.appendChild(b);
  }
  const back = el(`<button type="button">Back</button>`);
  back.onclick = async () => { state.page = 'patients'; state.patientDetail = null; await refreshPage(); };
  actions.appendChild(back);
  wrap.appendChild(header);

  // Finance strip
  const f = d.finance || {};
  wrap.appendChild(el(`<div class="panel"><h3>Financial summary</h3>
    <div class="row">
      <span>Budget ${money(f.approved_budget)}</span>
      <span>Estimated ${money(f.total_estimated)}</span>
      <span>Actual ${money(f.total_actual)}</span>
      <span>Remaining ${money(f.remaining_budget)}</span>
      <span>Paid ${money(f.total_paid)}</span>
      <span><strong>Outstanding ${money(f.outstanding_balance)}</strong></span>
    </div></div>`));

  // Cases
  const casesPanel = el(`<div class="panel"><h3>Cases</h3><table>
    <thead><tr><th>Code</th><th>Specialty</th><th>Status</th><th>Specialist</th><th>Diagnosis</th></tr></thead>
    <tbody></tbody></table></div>`);
  d.cases.forEach((c) => {
    casesPanel.querySelector('tbody').appendChild(el(`<tr>
      <td>${c.case_code}</td><td>${c.specialty_name}</td><td>${c.status}</td>
      <td>${c.specialist_name}</td><td>${c.primary_diagnosis || ''}</td></tr>`));
  });
  wrap.appendChild(casesPanel);

  // Clinical
  const clin = el(`<div class="panel"><h3>Clinical records</h3></div>`);
  d.clinicalRecords.forEach((r) => {
    clin.appendChild(el(`<div style="margin-bottom:0.75rem">
      <div><strong>${r.case_code}</strong> · ${String(r.visit_date).slice(0, 10)} · ${r.specialty_code}</div>
      <div class="muted">${r.observations || ''}</div>
      ${r.clinical_redacted
        ? '<div class="banner lock-held">Clinical specialty data hidden (cross-specialty isolation).</div>'
        : `<pre class="json">${JSON.stringify(r.specialty_data, null, 2)}</pre>`}
    </div>`));
  });
  wrap.appendChild(clin);

  // Appointments
  const ap = el(`<div class="panel"><h3>Appointments</h3><table>
    <thead><tr><th>Code</th><th>When</th><th>Type</th><th>Status</th><th>Reminder</th></tr></thead>
    <tbody></tbody></table></div>`);
  d.appointments.forEach((a) => {
    ap.querySelector('tbody').appendChild(el(`<tr>
      <td>${a.appointment_code}</td>
      <td>${new Date(a.scheduled_start).toLocaleString()}</td>
      <td>${a.appointment_type}</td><td>${a.status}</td>
      <td>${a.reminder_channel || '—'} / ${a.reminder_status}</td></tr>`));
  });
  wrap.appendChild(ap);

  renderShell(wrap);
}

function renderAppointments() {
  const panel = el(`<div class="panel"><h3>Appointments</h3>
    <div class="row" style="margin-bottom:0.75rem">
      <button class="primary" id="dispatch" type="button">Dispatch mock reminders</button>
    </div>
    <table><thead><tr><th>Code</th><th>Patient</th><th>Specialist</th><th>When</th><th>Status</th><th>Reminder</th></tr></thead>
    <tbody></tbody></table></div>`);
  state.appointments.forEach((a) => {
    panel.querySelector('tbody').appendChild(el(`<tr>
      <td>${a.appointment_code}</td><td>${a.patient_code} ${a.patient_name}</td>
      <td>${a.specialist_name}</td><td>${new Date(a.scheduled_start).toLocaleString()}</td>
      <td>${a.status}</td><td>${a.reminder_channel || '—'} / ${a.reminder_status}</td></tr>`));
  });
  panel.querySelector('#dispatch').onclick = async () => {
    try {
      const res = await api('/appointments/reminders/dispatch', { method: 'POST', body: {} });
      state.notice = `Dispatched ${res.dispatched} mock reminder(s).`;
      await refreshPage();
    } catch (e) { state.error = e.message; render(); }
  };
  renderShell(panel);
}

function renderFinance() {
  const wrap = el(`<div></div>`);
  if (state.johnFinance) {
    const s = state.johnFinance.summary;
    wrap.appendChild(el(`<div class="panel"><h3>John Smith (PAT-0001) — Appendix E</h3>
      <div class="row">
        <span>Budget ${money(s.approved_budget)}</span>
        <span>Estimated ${money(s.total_estimated)}</span>
        <span>Actual ${money(s.total_actual)}</span>
        <span>Remaining ${money(s.remaining_budget)}</span>
        <span>Paid ${money(s.total_paid)}</span>
        <span><strong>Outstanding ${money(s.outstanding_balance)}</strong></span>
      </div>
      <p class="muted">Specialist payouts use specialties.specialist_rate_percent (default 60%).</p>
    </div>`));
  }
  const pays = el(`<div class="panel"><h3>Specialist payments</h3>
    <table><thead><tr><th>Code</th><th>Case</th><th>Specialist</th><th>Basis</th><th>Rate</th><th>Amount</th><th>Status</th></tr></thead>
    <tbody></tbody></table></div>`);
  (state.payments || []).forEach((p) => {
    pays.querySelector('tbody').appendChild(el(`<tr>
      <td>${p.payment_code}</td><td>${p.case_code}</td><td>${p.specialist_name}</td>
      <td>${money(p.actual_basis)}</td><td>${p.rate_percent}%</td>
      <td>${money(p.calculated_amount)}</td><td>${p.status}</td></tr>`));
  });
  wrap.appendChild(pays);
  renderShell(wrap);
}

function renderAudit() {
  const panel = el(`<div class="panel"><h3>Audit log</h3>
    <table><thead><tr><th>When</th><th>Actor</th><th>Entity</th><th>Action</th><th>Reason</th></tr></thead>
    <tbody></tbody></table></div>`);
  state.auditLogs.forEach((a) => {
    panel.querySelector('tbody').appendChild(el(`<tr>
      <td>${new Date(a.occurred_at).toLocaleString()}</td>
      <td>${a.actor_username || '—'}</td>
      <td>${a.entity_type} ${a.entity_id}</td>
      <td>${a.action}</td><td>${a.reason || ''}</td></tr>`));
  });
  renderShell(panel);
}

function render() {
  if (!state.user) return renderLogin();
  if (state.page === 'patients') return renderPatients();
  if (state.page === 'patient') return renderPatientDetail();
  if (state.page === 'appointments') return renderAppointments();
  if (state.page === 'finance') return renderFinance();
  if (state.page === 'audit') return renderAudit();
  return renderPatients();
}

boot();
