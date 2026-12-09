const TOKEN_KEY = 'mcms_token';
const LOCK_KEY = 'mcms_locks';

const state = {
  user: null,
  page: 'patients',
  patients: [],
  patientDetail: null,
  appointments: [],
  specialists: [],
  payments: [],
  auditLogs: [],
  report: null,
  specialties: [],
  allCases: [],
  settings: [],
  error: null,
  notice: null,
  searchQ: '',
  showRegister: false,
  reportFrom: '2026-01-01',
  reportTo: '2026-12-31',
  financePatientId: null,
  financeSummary: null,
  lockPollId: null,
};

function getToken() { return localStorage.getItem(TOKEN_KEY); }
function setToken(t) { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); }
function getLocks() { try { return JSON.parse(localStorage.getItem(LOCK_KEY) || '{}'); } catch { return {}; } }
function setLockToken(patientId, token) {
  const locks = getLocks();
  if (token) locks[patientId] = token; else delete locks[patientId];
  localStorage.setItem(LOCK_KEY, JSON.stringify(locks));
}
function money(n) { return `€${Number(n || 0).toFixed(2)}`; }
function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  // Prefer a single root. If markup accidentally has siblings (historical BUG-00),
  // wrap them so querySelector('#…') still finds controls outside the first node.
  if (t.content.childElementCount <= 1) return t.content.firstElementChild;
  const wrap = document.createElement('div');
  wrap.appendChild(t.content);
  return wrap;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function canLockRole(role) {
  return ['ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST', 'SYSTEM_ADMIN'].includes(role);
}
function canEditPatient(role) {
  return ['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN', 'DENTIST', 'PODIATRIST'].includes(role);
}
function stopLockPoll() {
  if (state.lockPollId) { clearInterval(state.lockPollId); state.lockPollId = null; }
}
function lockStillValid(lock) {
  if (!lock?.isLocked) return false;
  if (!lock.expiresAt) return true;
  return new Date(lock.expiresAt).getTime() > Date.now();
}

function showFormError(msg) {
  state.error = msg;
  const main = document.getElementById('main');
  if (!main) { render(); return; }
  main.querySelectorAll('.banner.error').forEach((n) => n.remove());
  main.prepend(el(`<div class="banner error">${esc(msg)}</div>`));
}

function startLockPoll(patientId) {
  stopLockPoll();
  state.lockPollId = setInterval(async () => {
    if (state.page !== 'patient' || !state.patientDetail || state.patientDetail.patient.patient_id !== patientId) {
      stopLockPoll();
      return;
    }
    try {
      const detail = await api(`/patients/${patientId}`);
      const prev = state.patientDetail.lock?.waitingRequests?.length || 0;
      const next = detail.lock?.waitingRequests?.length || 0;
      const wasHolding = state.patientDetail.lock?.isLocked
        && state.patientDetail.lock?.lockedByUserId === state.user.userId
        && lockStillValid(state.patientDetail.lock);
      const nowHolding = detail.lock?.isLocked
        && detail.lock?.lockedByUserId === state.user.userId
        && lockStillValid(detail.lock);
      state.patientDetail = detail;
      if (wasHolding && !nowHolding) {
        state.notice = 'Your edit lock expired or was released. Re-acquire to keep editing (draft fields were not auto-saved).';
        stopLockPoll();
        render();
        return;
      }
      if (next > prev) {
        state.notice = `Access requested by ${detail.lock.waitingRequests.map((r) => r.requester_name).join(', ')}. Consider releasing when finished.`;
      }
      render();
    } catch { /* ignore transient poll errors */ }
  }, 5000);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData) && options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.lockToken) headers['X-Lock-Token'] = options.lockToken;
  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
    body: options.body === undefined
      ? undefined
      : (options.body instanceof FormData ? options.body : JSON.stringify(options.body)),
  });
  if (options.raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Request failed (${res.status})`);
    err.status = res.status; err.details = data?.error?.details; throw err;
  }
  return data;
}

async function login(username, password = 'DemoPass123!') {
  const data = await api('/auth/login', { method: 'POST', body: { username, password } });
  setToken(data.token); state.user = data.user; state.page = 'patients'; await refreshPage();
}

async function boot() {
  if (!getToken()) return render();
  try { state.user = (await api('/auth/me')).user; await refreshPage(); }
  catch { setToken(null); render(); }
}

async function refreshPage() {
  state.error = null;
  try {
    if (state.page === 'patients' && !state.patientDetail) {
      const q = state.searchQ ? `?q=${encodeURIComponent(state.searchQ)}` : '';
      state.patients = (await api(`/patients${q}`)).patients;
    } else if (state.page === 'patient' && state.patientDetail) {
      state.patientDetail = await api(`/patients/${state.patientDetail.patient.patient_id}`);
    } else if (state.page === 'appointments') {
      const [a, s, p] = await Promise.all([
        api('/appointments'),
        api('/appointments/directory/specialists'),
        api('/patients'),
      ]);
      state.appointments = a.appointments;
      state.specialists = s.specialists;
      state.patients = p.patients;
    } else if (state.page === 'finance') {
      const pats = await api('/patients');
      state.patients = pats.patients;
      if (!state.financePatientId) {
        const john = pats.patients.find((p) => p.patient_code === 'PAT-0001');
        state.financePatientId = john?.patient_id || pats.patients[0]?.patient_id || null;
      }
      if (state.financePatientId) {
        state.financeSummary = await api(`/finance/patients/${state.financePatientId}/summary`);
      }
      state.payments = (await api('/finance/specialist-payments').catch(() => ({ payments: [] }))).payments || [];
      state.allCases = (await api('/cases').catch(() => ({ cases: [] }))).cases || [];
    } else if (state.page === 'reports') {
      state.report = await api(`/finance/reports?from=${encodeURIComponent(state.reportFrom)}&to=${encodeURIComponent(state.reportTo)}`);
    } else if (state.page === 'audit') {
      state.auditLogs = (await api('/admin/audit-logs?limit=50')).auditLogs;
      state.specialties = (await api('/admin/specialties')).specialties;
      if (state.user.role === 'SYSTEM_ADMIN') {
        state.settings = (await api('/admin/settings').catch(() => ({ settings: [] }))).settings || [];
      }
    }
  } catch (err) { state.error = err.message; }
  render();
}

function renderLogin() {
  stopLockPoll();
  const root = document.getElementById('app'); root.innerHTML = '';
  const box = el(`<div class="login-wrap">
    <h1>Medical Center Management</h1>
    <p>Password for all accounts: <strong>DemoPass123!</strong></p>
    <div class="field"><label>Username</label><input id="u" value="dr.brown" /></div>
    <div class="field"><label>Password</label><input id="p" type="password" value="DemoPass123!" /></div>
    <button class="primary" id="loginBtn">Sign in</button>
    <div class="demo-grid" id="demos"></div>
    <p class="muted" id="loginErr"></p></div>`);
  root.appendChild(box);
  [['receptionist', 'Reception'], ['dr.brown', 'Dentist'], ['dr.wilson', 'Podiatrist'], ['finance', 'Finance'], ['sysadmin', 'SysAdmin']]
    .forEach(([u, label]) => {
      const b = el(`<button type="button">${label}<br><span class="muted">${u}</span></button>`);
      b.onclick = () => login(u).catch((e) => { box.querySelector('#loginErr').textContent = e.message; });
      box.querySelector('#demos').appendChild(b);
    });
  box.querySelector('#loginBtn').onclick = () => login(box.querySelector('#u').value, box.querySelector('#p').value)
    .catch((e) => { box.querySelector('#loginErr').textContent = e.message; });
}

function navButton(id, label) {
  const b = el(`<button type="button">${label}</button>`);
  if (state.page === id || (id === 'patients' && state.page === 'patient')) b.classList.add('active');
  b.onclick = async () => {
    stopLockPoll();
    state.page = id;
    state.patientDetail = null;
    await refreshPage();
  };
  return b;
}

function renderShell(content) {
  const root = document.getElementById('app'); root.innerHTML = '';
  const shell = el(`<div class="shell"><aside class="sidebar"></aside><main class="main" id="main"></main></div>`);
  const side = shell.querySelector('.sidebar');
  side.appendChild(el(`<h2>MCMS</h2>`));
  side.appendChild(el(`<div class="user">${esc(state.user.fullName)}<br>${esc(state.user.role)}</div>`));
  const nav = el(`<nav></nav>`);
  nav.appendChild(navButton('patients', 'Patients'));
  if (state.user.role !== 'FINANCE_ACCOUNTANT') nav.appendChild(navButton('appointments', 'Appointments'));
  nav.appendChild(navButton('finance', 'Finance'));
  if (['SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT', 'ADMIN_RECEPTIONIST'].includes(state.user.role)) {
    nav.appendChild(navButton('reports', 'Reports'));
  }
  if (['SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'].includes(state.user.role)) nav.appendChild(navButton('audit', 'Admin / Audit'));
  side.appendChild(nav);
  const logout = el(`<button type="button" style="margin-top:1.5rem">Sign out</button>`);
  logout.onclick = async () => {
    stopLockPoll();
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    setToken(null); state.user = null; render();
  };
  side.appendChild(logout);
  shell.querySelector('#main').appendChild(content);
  if (state.error) shell.querySelector('#main').prepend(el(`<div class="banner error">${esc(state.error)}</div>`));
  if (state.notice) {
    const warn = /exceed|over.?budget|warning/i.test(state.notice);
    shell.querySelector('#main').prepend(el(`<div class="banner ${warn ? 'lock-held' : 'lock-free'}">${esc(state.notice)}</div>`));
    state.notice = null;
  }
  root.appendChild(shell);
}

async function openPatient(id) {
  try {
    state.page = 'patient';
    const [detail, specialties] = await Promise.all([
      api(`/patients/${id}`),
      api('/admin/specialties').catch(() => ({ specialties: state.specialties || [] })),
    ]);
    state.specialties = specialties.specialties || state.specialties || [];
    state.patientDetail = detail;
    const lock = state.patientDetail.lock;
    if (lock?.isLocked && lock.lockedByUserId === state.user.userId) startLockPoll(id);
    else stopLockPoll();
    render();
  } catch (err) {
    state.error = err.message || String(err);
    state.page = 'patients';
    state.patientDetail = null;
    stopLockPoll();
    await refreshPage();
  }
}

async function acquireThenEdit(patientId) {
  try {
    const res = await api(`/patients/${patientId}/lock/acquire`, { method: 'POST', body: {} });
    setLockToken(patientId, res.lock.lockToken);
    state.notice = 'Lock acquired — edit form is open below. Release when finished.';
    await openPatient(patientId);
    const form = document.getElementById('editPatientPanel');
    if (form) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    state.error = e.message;
    render();
  }
}

function renderPatients() {
  stopLockPoll();
  const panel = el(`<div class="panel"><h3>Patients</h3>
    <p class="help">Open a patient to view details. To change demographics/clinical data: <strong>Open → Acquire lock then Edit</strong>.</p>
    <div class="row" style="margin-bottom:0.75rem">
      <input id="q" placeholder="Search code / name / email" style="max-width:280px" value="${esc(state.searchQ)}" />
      <button id="search">Search</button>
      <button type="button" id="toggleReg">${state.showRegister ? 'Hide register form' : 'Register new patient'}</button>
    </div>
    <div id="createBox"></div>
    <table><thead><tr><th>Code</th><th>Name</th><th>DOB</th><th>Contact</th><th>Actions</th></tr></thead>
    <tbody id="tbody"></tbody></table></div>`);

  state.patients.forEach((p) => {
    const contact = [p.phone, p.email].filter(Boolean).join(' · ') || '—';
    const tr = el(`<tr>
      <td><a href="#">${esc(p.patient_code)}</a></td>
      <td>${esc(p.full_name)}</td>
      <td>${esc(String(p.date_of_birth).slice(0, 10))}</td>
      <td>${esc(contact)}</td>
      <td class="row"></td></tr>`);
    tr.querySelector('a').onclick = (e) => { e.preventDefault(); openPatient(p.patient_id).catch((err) => { state.error = err.message; render(); }); };
    const openBtn = el(`<button type="button">Open</button>`);
    openBtn.onclick = () => openPatient(p.patient_id).catch((err) => { state.error = err.message; render(); });
    tr.querySelector('td:last-child').appendChild(openBtn);
    if (canLockRole(state.user.role) && canEditPatient(state.user.role)) {
      const editBtn = el(`<button class="primary" type="button">Edit</button>`);
      editBtn.onclick = () => acquireThenEdit(p.patient_id);
      tr.querySelector('td:last-child').appendChild(editBtn);
    }
    panel.querySelector('#tbody').appendChild(tr);
  });

  panel.querySelector('#search').onclick = async () => {
    state.searchQ = panel.querySelector('#q').value.trim();
    await refreshPage();
  };
  panel.querySelector('#toggleReg').onclick = () => {
    state.showRegister = !state.showRegister;
    state.searchQ = panel.querySelector('#q').value.trim();
    render();
  };

  if (state.showRegister && ['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
    const box = el(`<div class="panel nested"><h3>Register patient</h3>
      <div class="grid-2">
        <div class="field"><label>Full name *</label><input id="cn" /></div>
        <div class="field"><label>DOB *</label><input id="cd" type="date" /></div>
        <div class="field"><label>Phone</label><input id="cp" /></div>
        <div class="field"><label>Email</label><input id="ce" /></div>
        <div class="field"><label>Address</label><input id="ca" /></div>
        <div class="field"><label>Emergency contact</label><input id="cem" /></div>
        <div class="field"><label>Medical notes</label><input id="cm" /></div>
      </div>
      <button class="primary" id="cbtn">Create patient</button></div>`);
    box.querySelector('#cbtn').onclick = async () => {
      try {
        const body = {
          fullName: box.querySelector('#cn').value,
          dateOfBirth: box.querySelector('#cd').value,
          phone: box.querySelector('#cp').value,
          email: box.querySelector('#ce').value,
          address: box.querySelector('#ca').value,
          emergencyContact: box.querySelector('#cem').value,
          medicalNotes: box.querySelector('#cm').value,
        };
        const res = await api('/patients', { method: 'POST', body });
        state.showRegister = false;
        state.notice = `Created ${res.patient.patient_code} — opened for review. Use “Acquire lock then Edit” to change fields.`;
        await openPatient(res.patient.patient_id);
      } catch (e) { showFormError(e.message); }
    };
    panel.querySelector('#createBox').appendChild(box);
  }
  renderShell(panel);
}

function renderPatientDetail() {
  const d = state.patientDetail; const p = d.patient; const lock = d.lock; const wrap = el(`<div></div>`);
  const holding = lock.isLocked && lock.lockedByUserId === state.user.userId && lockStillValid(lock);
  const staleOwnLock = lock.isLocked && lock.lockedByUserId === state.user.userId && !lockStillValid(lock);
  const canLock = canLockRole(state.user.role);
  const financeOnly = state.user.role === 'FINANCE_ACCOUNTANT';

  if (financeOnly) {
    wrap.appendChild(el(`<div class="banner lock-free">
      Finance role: this page is a <strong>read-only financial summary</strong>.
      To record budgets, invoices, patient payments, approve cases, or calculate specialist pay, use the <strong>Finance</strong> nav page.
      Clinical edit locks do not apply to finance writes.
    </div>`));
  } else if (staleOwnLock) {
    wrap.appendChild(el(`<div class="banner lock-held">
      Your edit lock <strong>expired</strong> at ${new Date(lock.expiresAt).toLocaleString()}.
      Click <strong>Acquire lock then Edit</strong> again before saving. Untyped drafts are not kept across a full page reload.
    </div>`));
  } else if (lock.isLocked) {
    wrap.appendChild(el(`<div class="banner ${holding ? 'lock-free' : 'lock-held'}">
      ${holding
        ? `You hold the edit lock until ${new Date(lock.expiresAt).toLocaleString()}. Edit forms below are enabled. Release when finished.`
        : `In use by <strong>${esc(lock.lockedByName)}</strong> until ${new Date(lock.expiresAt).toLocaleString()}.
           <strong>Read-only viewing is allowed.</strong> Wait for release/expiry, or request access.`}
      ${lock.waitingRequests?.length
        ? `<div class="muted">Waiting requests: ${lock.waitingRequests.map((r) => esc(r.requester_name)).join(', ')}</div>`
        : ''}
    </div>`));
  } else {
    wrap.appendChild(el(`<div class="banner lock-free">
      No active lock. To edit this patient: click <strong>Acquire lock then Edit</strong> (locks the record, then opens the edit form).
      Policy: others may still view while you hold the lock.
    </div>`));
  }

  const header = el(`<div class="panel"><div class="row" style="justify-content:space-between">
    <div><h3 style="margin:0">${esc(p.full_name)} <span class="muted">${esc(p.patient_code)}</span></h3>
      <div class="muted">DOB ${esc(String(p.date_of_birth).slice(0, 10))} · v${p.version} · ${esc(p.phone || '—')} · ${esc(p.email || '—')}</div>
      <div class="muted">Address: ${esc(p.address || '—')}</div>
      <div class="muted">Emergency: ${esc(p.emergency_contact || '—')} · ${esc(p.medical_notes || '')}</div></div>
    <div class="row" id="lockActions"></div></div></div>`);
  const actions = header.querySelector('#lockActions');

  if (canLock && (!lock.isLocked || staleOwnLock)) {
    const b = el(`<button class="primary" type="button">Acquire lock then Edit</button>`);
    b.onclick = () => acquireThenEdit(p.patient_id);
    actions.appendChild(b);
  }
  if (canLock && holding) {
    const b = el(`<button type="button">Release lock</button>`);
    b.onclick = async () => {
      try {
        const token = getLocks()[p.patient_id] || lock.lockToken;
        await api(`/patients/${p.patient_id}/lock/release`, { method: 'POST', lockToken: token, body: { lockToken: token } });
        setLockToken(p.patient_id, null);
        stopLockPoll();
        state.notice = 'Lock released.';
        await openPatient(p.patient_id);
      } catch (e) { showFormError(e.message); }
    };
    actions.appendChild(b);
  }
  if (canLock && lock.isLocked && !holding) {
    const b = el(`<button type="button">Request access</button>`);
    b.onclick = async () => {
      try {
        const res = await api(`/patients/${p.patient_id}/lock/request`, { method: 'POST', body: { note: 'Please release when free' } });
        state.notice = `${res.message || 'Access requested.'} The holder is notified on their next refresh (polls every 5s while they hold the lock).`;
        await openPatient(p.patient_id);
      } catch (e) { showFormError(e.message); }
    };
    actions.appendChild(b);
  }
  if (['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
    const sched = el(`<button type="button">Schedule appointment</button>`);
    sched.onclick = async () => {
      state.page = 'appointments';
      state.patientDetail = null;
      stopLockPoll();
      await refreshPage();
      state.notice = `Pick specialist/time below — patient preselected as ${p.patient_code}.`;
      state._preselectPatientId = p.patient_id;
      render();
    };
    actions.appendChild(sched);
  }
  const back = el(`<button type="button">Back</button>`);
  back.onclick = async () => {
    stopLockPoll();
    state.page = 'patients';
    state.patientDetail = null;
    await refreshPage();
  };
  actions.appendChild(back);
  wrap.appendChild(header);

  if (holding && canEditPatient(state.user.role)) {
    const edit = el(`<div class="panel" id="editPatientPanel"><h3>Edit patient (you hold the lock)</h3>
      <p class="help">Save writes demographics. Clinical notes and cases are in the sections below.</p>
      <div class="grid-2">
        <div class="field"><label>Full name</label><input id="enm" value="${esc(p.full_name || '')}" /></div>
        <div class="field"><label>Address</label><input id="ead" value="${esc(p.address || '')}" /></div>
        <div class="field"><label>Phone</label><input id="eph" value="${esc(p.phone || '')}" /></div>
        <div class="field"><label>Email</label><input id="eem" value="${esc(p.email || '')}" /></div>
        <div class="field"><label>Emergency</label><input id="eec" value="${esc(p.emergency_contact || '')}" /></div>
        <div class="field"><label>Medical notes</label><input id="emn" value="${esc(p.medical_notes || '')}" /></div>
      </div><button class="primary" id="esave">Save patient</button></div>`);
    edit.querySelector('#esave').onclick = async () => {
      try {
        await api(`/patients/${p.patient_id}`, {
          method: 'PUT',
          lockToken: getLocks()[p.patient_id] || lock.lockToken,
          body: {
            fullName: edit.querySelector('#enm').value,
            address: edit.querySelector('#ead').value,
            phone: edit.querySelector('#eph').value,
            email: edit.querySelector('#eem').value,
            emergencyContact: edit.querySelector('#eec').value,
            medicalNotes: edit.querySelector('#emn').value,
            version: p.version,
          },
        });
        state.notice = 'Patient updated.';
        await openPatient(p.patient_id);
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(edit);
  } else if (canLock && !lock.isLocked) {
    wrap.appendChild(el(`<div class="panel muted-panel">
      <h3>Edit patient</h3>
      <p class="help">No edit form yet — click <strong>Acquire lock then Edit</strong> above to unlock editing.</p>
    </div>`));
  }

  const f = d.finance || {};
  const rem = Number(f.remaining_budget);
  wrap.appendChild(el(`<div class="panel"><h3>Financial summary</h3>
    <div class="row">
      <span>Budget ${money(f.approved_budget)}</span>
      <span>Estimated ${money(f.total_estimated)}</span>
      <span>Actual ${money(f.total_actual)}</span>
      <span>Invoiced ${money(f.total_invoiced)}</span>
      <span>Paid ${money(f.total_paid)}</span>
      <span><strong>Outstanding ${money(f.outstanding_balance)}</strong></span>
      <span>Remaining budget ${money(f.remaining_budget)}</span>
    </div>
    ${Number.isFinite(rem) && rem < 0 ? `<div class="banner lock-held" style="margin-top:0.75rem">Budget overrun: remaining budget is ${money(rem)} (actuals exceed approved budget).</div>` : ''}
    <table style="margin-top:0.75rem"><thead><tr><th>Case</th><th>Est</th><th>Act</th><th>Var</th><th>Invoiced</th><th>Paid</th><th>Out</th></tr></thead>
    <tbody>${(d.caseFinance || []).map((c) => `<tr><td>${esc(c.case_code)}</td><td>${money(c.estimated)}</td><td>${money(c.actual)}</td><td>${money(c.variance)}</td><td>${money(c.invoiced)}</td><td>${money(c.paid)}</td><td>${money(c.outstanding)}</td></tr>`).join('')}</tbody></table>
  </div>`));

  wrap.appendChild(el(`<div class="panel"><h3>Treatment plans</h3>
    <table><thead><tr><th>Case</th><th>Summary</th><th>Sessions</th><th>Estimated</th><th>Approval</th></tr></thead>
    <tbody>${(d.treatmentPlans || []).length
      ? (d.treatmentPlans || []).map((tp) => `<tr>
          <td>${esc(tp.case_code)}</td><td>${esc(tp.summary || '')}</td>
          <td>${esc(tp.planned_sessions)}</td><td>${money(tp.estimated_cost)}</td>
          <td>${esc(tp.approval_status)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">No treatment plans yet.</td></tr>'}</tbody></table>
  </div>`));

  const casesPanel = el(`<div class="panel"><h3>Cases</h3>
    <table><thead><tr><th>Code</th><th>Dept</th><th>Status</th><th>Fin. approved</th><th>Specialist</th><th>Diagnosis</th><th>Actions</th></tr></thead>
    <tbody></tbody></table>
    <div id="caseTools"></div></div>`);
  d.cases.forEach((c) => {
    const tr = el(`<tr>
      <td>${esc(c.case_code)}</td><td>${esc(c.department_name || c.specialty_name)}</td><td>${esc(c.status)}</td>
      <td>${c.finance_approved ? 'Yes' : 'No'}</td><td>${esc(c.specialist_name)}</td><td>${esc(c.primary_diagnosis || '')}</td>
      <td class="row"></td></tr>`);
    const actionsCell = tr.querySelector('td:last-child');
    if (holding && ['DENTIST', 'PODIATRIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
      const statusSel = el(`<select>
        ${['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED'].map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}
      </select>`);
      const apply = el(`<button type="button">Set status</button>`);
      apply.onclick = async () => {
        try {
          await api(`/cases/${c.case_id}/status`, { method: 'PATCH', body: { status: statusSel.value } });
          state.notice = `${c.case_code} → ${statusSel.value}`;
          await openPatient(p.patient_id);
        } catch (e) { showFormError(e.message); }
      };
      actionsCell.appendChild(statusSel);
      actionsCell.appendChild(apply);
    } else {
      actionsCell.textContent = '—';
    }
    casesPanel.querySelector('tbody').appendChild(tr);
  });
  wrap.appendChild(casesPanel);

  const tools = casesPanel.querySelector('#caseTools');
  if (holding && ['DENTIST', 'PODIATRIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
    const specialtyDefault = state.user.role === 'DENTIST' ? 'DENTISTRY' : state.user.role === 'PODIATRIST' ? 'PODIATRY' : 'DENTISTRY';
    const specialtyOpts = (state.specialties || []).length
      ? state.specialties.map((s) => `<option value="${esc(s.code)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')
      : '<option value="DENTISTRY">DENTISTRY</option><option value="PODIATRY">PODIATRY</option>';
    const createCase = el(`<div class="panel nested"><h3>New case</h3>
      <div class="grid-2">
        <div class="field"><label>Specialty</label>
          <select id="ncspec">${specialtyOpts}</select></div>
        <div class="field"><label>Diagnosis</label><input id="ncdiag" /></div>
      </div>
      <button class="primary" id="ncbtn">Create case</button></div>`);
    if ([...createCase.querySelector('#ncspec').options].some((o) => o.value === specialtyDefault)) {
      createCase.querySelector('#ncspec').value = specialtyDefault;
    }
    createCase.querySelector('#ncbtn').onclick = async () => {
      try {
        const res = await api('/cases', {
          method: 'POST',
          lockToken: getLocks()[p.patient_id] || lock.lockToken,
          body: {
            patientId: p.patient_id,
            specialtyCode: createCase.querySelector('#ncspec').value,
            diagnosis: createCase.querySelector('#ncdiag').value,
            lockToken: getLocks()[p.patient_id] || lock.lockToken,
          },
        });
        state.notice = `Created case ${res.case.case_code}`;
        await openPatient(p.patient_id);
      } catch (e) { showFormError(e.message); }
    };
    tools.appendChild(createCase);

    if (d.cases.length) {
      const plan = el(`<div class="panel nested"><h3>Add treatment plan (estimate)</h3>
        <div class="grid-2">
          <div class="field"><label>Case</label><select id="plcase">${d.cases.map((c) => `<option value="${c.case_id}">${esc(c.case_code)}</option>`).join('')}</select></div>
          <div class="field"><label>Estimated cost (€)</label><input id="plcost" type="number" step="0.01" value="100" /></div>
          <div class="field"><label>Sessions</label><input id="plsess" type="number" value="1" /></div>
          <div class="field"><label>Summary</label><input id="plsum" value="Treatment plan" /></div>
        </div>
        <button class="primary" id="plbtn">Save plan</button></div>`);
      plan.querySelector('#plbtn').onclick = async () => {
        try {
          const res = await api(`/cases/${plan.querySelector('#plcase').value}/plans`, {
            method: 'POST',
            body: {
              summary: plan.querySelector('#plsum').value,
              estimatedCost: Number(plan.querySelector('#plcost').value),
              plannedSessions: Number(plan.querySelector('#plsess').value),
            },
          });
          state.notice = res.overBudgetWarning || `Plan saved (${money(res.plan.estimated_cost)})`;
          await openPatient(p.patient_id);
        } catch (e) { showFormError(e.message); }
      };
      tools.appendChild(plan);

      const actual = el(`<div class="panel nested"><h3>Record actual cost</h3>
        <div class="grid-2">
          <div class="field"><label>Case</label><select id="accase">${d.cases.map((c) => `<option value="${c.case_id}">${esc(c.case_code)}</option>`).join('')}</select></div>
          <div class="field"><label>Amount (€)</label><input id="acamt" type="number" step="0.01" value="100" /></div>
          <div class="field"><label>Variance reason (if ≠ estimate)</label><input id="acvar" /></div>
          <div class="field"><label>Notes</label><input id="acnotes" /></div>
        </div>
        <button class="primary" id="acbtn">Record ACTUAL</button></div>`);
      actual.querySelector('#acbtn').onclick = async () => {
        try {
          const res = await api('/finance/transactions', {
            method: 'POST',
            body: {
              patientId: p.patient_id,
              caseId: Number(actual.querySelector('#accase').value),
              transactionType: 'ACTUAL',
              amount: Number(actual.querySelector('#acamt').value),
              varianceReason: actual.querySelector('#acvar').value || undefined,
              notes: actual.querySelector('#acnotes').value || undefined,
            },
          });
          state.notice = res.budgetWarning || `Actual recorded ${money(res.transaction.amount)}`;
          await openPatient(p.patient_id);
        } catch (e) { showFormError(e.message); }
      };
      tools.appendChild(actual);
    }
  }

  const clin = el(`<div class="panel"><h3>Clinical records (specialty-specific)</h3>
    <p class="help">Specialty fields are visible only to matching clinicians (and sysadmin). Cross-specialty viewers see a redacted notice.</p></div>`);
  d.clinicalRecords.forEach((r) => {
    let body;
    if (r.clinical_redacted) {
      body = '<div class="banner lock-held">Clinical specialty data hidden (cross-specialty isolation). Only the owning specialty role and System Admin can view these fields.</div>';
    } else if (r.specialty_data && typeof r.specialty_data === 'object') {
      const rows = Object.entries(r.specialty_data).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(Array.isArray(v) ? v.join(', ') : v)}</td></tr>`).join('');
      body = `<table class="kv">${rows}</table>`;
    } else {
      body = `<pre class="json">${esc(JSON.stringify(r.specialty_data, null, 2))}</pre>`;
    }
    clin.appendChild(el(`<div style="margin-bottom:0.75rem">
      <div><strong>${esc(r.case_code)}</strong> · ${esc(String(r.visit_date).slice(0, 10))} · ${esc(r.specialty_code)}</div>
      <div class="muted">Observations: ${esc(r.observations || '—')}</div>
      <div class="muted">Doctor notes: ${esc(r.doctor_notes || '—')}</div>
      <div class="muted">Progress notes: ${esc(r.progress_notes || '—')}</div>
      ${body}
    </div>`));
  });
  wrap.appendChild(clin);

  if (holding && ['DENTIST', 'PODIATRIST'].includes(state.user.role)) {
    const myCase = d.cases.find((c) => (state.user.role === 'DENTIST' ? c.specialty_code === 'DENTISTRY' : c.specialty_code === 'PODIATRY'));
    if (myCase) {
      const form = el(`<div class="panel"><h3>Add ${esc(myCase.specialty_code)} clinical note</h3>
        <div class="field"><label>Observations</label><input id="cobs" /></div>
        <div class="field"><label>Doctor notes</label><input id="cdoc" /></div>
        <div class="field"><label>Progress notes</label><input id="cprog" /></div>
        <div id="specFields"></div>
        <button class="primary" id="csave">Save clinical record</button></div>`);
      const sf = form.querySelector('#specFields');
      if (myCase.specialty_code === 'DENTISTRY') {
        sf.innerHTML = `<div class="grid-2">
          <div class="field"><label>Teeth FDI (comma)</label><input id="teeth" value="16,17" /></div>
          <div class="field"><label>Treatment type</label><input id="ttype" value="Dental restoration" /></div>
          <div class="field"><label>Radiograph findings</label><input id="xray" /></div>
          <div class="field"><label>Periodontal notes</label><input id="perio" /></div></div>`;
      } else {
        sf.innerHTML = `<div class="grid-2">
          <div class="field"><label>Affected area</label>
            <select id="area"><option>RIGHT_FOOT</option><option>LEFT_FOOT</option><option>BILATERAL</option><option>ANKLE</option></select></div>
          <div class="field"><label>Treatment type</label><input id="ttype" value="Physical therapy" /></div>
          <div class="field"><label>Gait</label><input id="gait" /></div>
          <div class="field"><label>Pressure</label><input id="press" /></div></div>`;
      }
      form.querySelector('#csave').onclick = async () => {
        try {
          let specialtyData;
          if (myCase.specialty_code === 'DENTISTRY') {
            specialtyData = {
              affected_teeth_fdi: form.querySelector('#teeth').value.split(',').map((s) => s.trim()).filter(Boolean),
              treatment_type: form.querySelector('#ttype').value,
              radiograph_findings: form.querySelector('#xray').value,
              periodontal_notes: form.querySelector('#perio').value,
            };
          } else {
            specialtyData = {
              affected_area: form.querySelector('#area').value,
              treatment_type: form.querySelector('#ttype').value,
              gait_assessment: form.querySelector('#gait').value,
              pressure_distribution: form.querySelector('#press').value,
            };
          }
          await api(`/cases/${myCase.case_id}/records`, {
            method: 'POST',
            lockToken: getLocks()[p.patient_id] || lock.lockToken,
            body: {
              observations: form.querySelector('#cobs').value,
              doctorNotes: form.querySelector('#cdoc').value,
              progressNotes: form.querySelector('#cprog').value,
              specialtyData,
            },
          });
          state.notice = 'Clinical record saved.';
          await openPatient(p.patient_id);
        } catch (e) { showFormError(e.message); }
      };
      wrap.appendChild(form);
    } else {
      wrap.appendChild(el(`<div class="panel nested"><p class="help">No ${state.user.role === 'DENTIST' ? 'DENTISTRY' : 'PODIATRY'} case yet — create one above to add clinical notes.</p></div>`));
    }
  }

  const att = el(`<div class="panel"><h3>Attachments</h3>
    <table><thead><tr><th>File</th><th>Case</th><th>Category</th><th>Description</th><th>Uploader</th><th>Date</th></tr></thead><tbody></tbody></table>
    <div id="attUpload"></div></div>`);
  (d.attachments || []).forEach((a) => {
    const tr = el(`<tr>
      <td><a href="#" data-id="${a.attachment_id}">${esc(a.file_name)}</a></td>
      <td>${esc(a.case_code)}</td><td>${esc(a.category)}</td>
      <td>${esc(a.description || '')}</td><td>${esc(a.uploader_name || '')}</td>
      <td>${new Date(a.uploaded_at).toLocaleString()}</td></tr>`);
    tr.querySelector('a').onclick = async (e) => {
      e.preventDefault();
      try {
        const res = await api(`/patients/${p.patient_id}/attachments/${a.attachment_id}`, { raw: true, method: 'GET' });
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = a.file_name; link.click();
        URL.revokeObjectURL(url);
      } catch (err) { showFormError(err.message); }
    };
    att.querySelector('tbody').appendChild(tr);
  });
  if (holding && ['DENTIST', 'PODIATRIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
    // Must be a single root element: el() only returns firstElementChild.
    const up = el(`<div class="upload-box" style="margin-top:0.75rem">
      <div class="grid-2">
        <div class="field"><label>Case</label><select id="acase">${d.cases.map((c) => `<option value="${c.case_id}">${esc(c.case_code)}</option>`).join('')}</select></div>
        <div class="field"><label>Category</label><select id="acat"><option>XRAY</option><option>PHOTOGRAPH</option><option>REPORT</option><option>OTHER</option></select></div>
        <div class="field"><label>Choose file</label><input id="afile" type="file" /></div>
        <div class="field"><label>Description</label><input id="adesc" /></div>
      </div>
      <p class="help">Upload requires the edit lock. Images and text files are supported.</p>
      <button class="primary" id="aup" type="button">Upload attachment</button>
    </div>`);
    up.querySelector('#aup').onclick = async () => {
      try {
        const file = up.querySelector('#afile').files?.[0];
        if (!file) throw new Error('Choose a file to upload');
        const contentBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            const b64 = result.includes(',') ? result.split(',')[1] : result;
            resolve(b64);
          };
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });
        await api(`/patients/${p.patient_id}/attachments`, {
          method: 'POST',
          lockToken: getLocks()[p.patient_id] || lock.lockToken,
          body: {
            caseId: Number(up.querySelector('#acase').value),
            category: up.querySelector('#acat').value,
            fileName: file.name,
            description: up.querySelector('#adesc').value,
            contentBase64,
          },
        });
        state.notice = 'Attachment uploaded.';
        await openPatient(p.patient_id);
      } catch (e) { showFormError(e.message); }
    };
    att.querySelector('#attUpload').appendChild(up);
  } else if (canLock && !holding) {
    att.querySelector('#attUpload').appendChild(el(`<p class="help">Acquire the edit lock to upload clinical attachments.</p>`));
  }
  wrap.appendChild(att);

  const ap = el(`<div class="panel"><h3>Appointments</h3><table>
    <thead><tr><th>Code</th><th>When</th><th>Dept</th><th>Type</th><th>Status</th><th>Reminder</th></tr></thead><tbody></tbody></table></div>`);
  d.appointments.forEach((a) => {
    ap.querySelector('tbody').appendChild(el(`<tr>
      <td>${esc(a.appointment_code)}</td><td>${new Date(a.scheduled_start).toLocaleString()}</td>
      <td>${esc(a.department_name || '')}</td><td>${esc(a.appointment_type)}</td><td>${esc(a.status)}</td>
      <td>${esc(a.reminder_channel || '—')} / ${a.reminder_lead_minutes || '?'}m / ${esc(a.reminder_status)}</td></tr>`));
  });
  wrap.appendChild(ap);
  renderShell(wrap);
}

function toLocalInputValue(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderAppointments() {
  stopLockPoll();
  const preselect = state._preselectPatientId;
  state._preselectPatientId = null;
  const panel = el(`<div class="panel"><h3>Appointments</h3>
    <div class="row" style="margin-bottom:0.75rem">
      <button class="primary" id="dispatch" type="button">Dispatch mock reminders</button>
    </div>
    <table><thead><tr><th>Code</th><th>Patient</th><th>Specialist</th><th>Dept</th><th>When</th><th>Dur</th><th>Type</th><th>Status</th><th>Reminder</th><th></th></tr></thead>
    <tbody></tbody></table>
    <div id="sched"></div></div>`);

  state.appointments.forEach((a) => {
    const tr = el(`<tr>
      <td>${esc(a.appointment_code)}</td><td>${esc(a.patient_code)} ${esc(a.patient_name)}</td>
      <td>${esc(a.specialist_name)}</td><td>${esc(a.department_name || a.specialty_code || '')}</td>
      <td>${new Date(a.scheduled_start).toLocaleString()}</td>
      <td>${esc(a.duration_minutes || '—')}m</td><td>${esc(a.appointment_type || '—')}</td>
      <td>${esc(a.status)}</td>
      <td>${esc(a.reminder_channel || '—')} / ${a.reminder_lead_minutes}m / ${esc(a.reminder_status)}</td>
      <td class="row"></td></tr>`);
    const cell = tr.querySelector('td:last-child');
    const canManageAppts = ['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(state.user.role);
    const canSpecialistStatus = ['DENTIST', 'PODIATRIST'].includes(state.user.role);
    if ((canManageAppts || canSpecialistStatus) && !['CANCELLED'].includes(a.status)) {
      if (canManageAppts && a.status !== 'COMPLETED') {
        const reschedWrap = el(`<span class="row"><input type="datetime-local" value="${toLocalInputValue(a.scheduled_start)}" style="width:auto" /><button type="button">Reschedule</button></span>`);
        reschedWrap.querySelector('button').onclick = async () => {
          try {
            const local = reschedWrap.querySelector('input').value;
            await api(`/appointments/${a.appointment_id}/reschedule`, {
              method: 'PATCH',
              body: { scheduledStart: new Date(local).toISOString() },
            });
            state.notice = `Rescheduled ${a.appointment_code}`;
            await refreshPage();
          } catch (e) { showFormError(e.message); }
        };
        cell.appendChild(reschedWrap);
      }
      const nextStatuses = [];
      if (canManageAppts || canSpecialistStatus) {
        if (a.status === 'PENDING') nextStatuses.push('CONFIRMED', 'CANCELLED', 'MISSED');
        if (a.status === 'CONFIRMED') nextStatuses.push('COMPLETED', 'CANCELLED', 'MISSED');
        if (a.status === 'MISSED' && canManageAppts) nextStatuses.push('CANCELLED');
      }
      nextStatuses.forEach((st) => {
        const b = el(`<button type="button">${st === 'CANCELLED' ? 'Cancel' : st.charAt(0) + st.slice(1).toLowerCase()}</button>`);
        b.onclick = async () => {
          try {
            await api(`/appointments/${a.appointment_id}/status`, { method: 'PATCH', body: { status: st } });
            state.notice = `${a.appointment_code} → ${st}`;
            await refreshPage();
          } catch (e) { showFormError(e.message); }
        };
        cell.appendChild(b);
      });
    }
    panel.querySelector('tbody').appendChild(tr);
  });

  panel.querySelector('#dispatch').onclick = async () => {
    try {
      const res = await api('/appointments/reminders/dispatch', { method: 'POST', body: {} });
      state.notice = `Dispatched ${res.dispatched} mock reminder(s).`;
      await refreshPage();
    } catch (e) { showFormError(e.message); }
  };

  if (['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
    const defaultPatient = preselect || state.patients[0]?.patient_id || '';
    const sched = el(`<div class="panel nested"><h3>Schedule appointment</h3>
      <div class="grid-2">
        <div class="field"><label>Patient</label>
          <select id="spid">${state.patients.map((p) => `<option value="${p.patient_id}">${esc(p.patient_code)} — ${esc(p.full_name)}</option>`).join('')}</select></div>
        <div class="field"><label>Specialist</label>
          <select id="ssp">${state.specialists.map((s) => `<option value="${s.specialist_id}">${esc(s.full_name)} (${esc(s.specialty_code)})</option>`).join('')}</select></div>
        <div class="field"><label>Start</label><input id="sst" value="${toLocalInputValue(new Date(Date.now() + 86400000).toISOString())}" type="datetime-local" /></div>
        <div class="field"><label>Duration min</label><input id="sdur" value="30" /></div>
        <div class="field"><label>Type</label><input id="stype" value="Consultation" /></div>
        <div class="field"><label>Reminder lead (min)</label><input id="slead" value="1440" /></div>
        <div class="field"><label>Reminder channel</label>
          <select id="schan"><option value="EMAIL">EMAIL</option><option value="SMS">SMS</option><option value="MOCK">MOCK</option></select></div>
      </div><button class="primary" id="sbtn">Create appointment</button></div>`);
    if (defaultPatient) sched.querySelector('#spid').value = String(defaultPatient);
    sched.querySelector('#sbtn').onclick = async () => {
      try {
        const local = sched.querySelector('#sst').value;
        await api('/appointments', {
          method: 'POST',
          body: {
            patientId: Number(sched.querySelector('#spid').value),
            specialistId: Number(sched.querySelector('#ssp').value),
            scheduledStart: new Date(local).toISOString(),
            durationMinutes: Number(sched.querySelector('#sdur').value),
            appointmentType: sched.querySelector('#stype').value,
            reminderLeadMinutes: Number(sched.querySelector('#slead').value),
            reminderChannel: sched.querySelector('#schan').value,
          },
        });
        state.notice = 'Appointment created.';
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    panel.querySelector('#sched').appendChild(sched);
  }
  renderShell(panel);
}

function renderFinance() {
  stopLockPoll();
  const wrap = el(`<div></div>`);
  const isFinanceWriter = ['FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'].includes(state.user.role);

  const picker = el(`<div class="panel"><h3>Finance</h3>
    <p class="help">Select a patient to view balances and (for Finance/SysAdmin) record budgets, invoices, and payments.</p>
    <div class="field" style="max-width:420px"><label>Patient</label>
      <select id="fpat">${state.patients.map((p) => `<option value="${p.patient_id}">${esc(p.patient_code)} — ${esc(p.full_name)}</option>`).join('')}</select>
    </div></div>`);
  if (state.financePatientId) picker.querySelector('#fpat').value = String(state.financePatientId);
  picker.querySelector('#fpat').onchange = async () => {
    state.financePatientId = Number(picker.querySelector('#fpat').value);
    await refreshPage();
  };
  wrap.appendChild(picker);

  if (state.financeSummary) {
    const s = state.financeSummary.summary;
    const pat = state.financeSummary.patient;
    const rem = Number(s.remaining_budget);
    wrap.appendChild(el(`<div class="panel"><h3>${esc(pat.full_name)} (${esc(pat.patient_code)})</h3>
      <div class="row">
        <span>Budget ${money(s.approved_budget)}</span>
        <span>Estimated ${money(s.total_estimated)}</span>
        <span>Actual ${money(s.total_actual)}</span>
        <span>Invoiced ${money(s.total_invoiced)}</span>
        <span>Paid ${money(s.total_paid)}</span>
        <span><strong>Outstanding ${money(s.outstanding_balance)}</strong></span>
        <span>Remaining budget ${money(s.remaining_budget)}</span>
      </div>
      ${Number.isFinite(rem) && rem < 0 ? `<div class="banner lock-held" style="margin-top:0.75rem">Budget overrun: remaining budget is ${money(rem)}.</div>` : ''}
      <table style="margin-top:0.75rem"><thead><tr><th>Case</th><th>Est</th><th>Act</th><th>Var</th><th>Invoiced</th><th>Paid</th><th>Out</th></tr></thead>
      <tbody>${(state.financeSummary.caseFinance || []).map((c) => `<tr><td>${esc(c.case_code)}</td><td>${money(c.estimated)}</td><td>${money(c.actual)}</td><td>${money(c.variance)}</td><td>${money(c.invoiced)}</td><td>${money(c.paid)}</td><td>${money(c.outstanding)}</td></tr>`).join('')}</tbody></table>
    </div>`));
  }

  if (isFinanceWriter && state.financePatientId) {
    const patientCases = (state.allCases || []).filter((c) => Number(c.patient_id) === Number(state.financePatientId));
    const caseOpts = patientCases.map((c) => `<option value="${c.case_id}">${esc(c.case_code)} (${esc(c.status)})</option>`).join('');

    const budget = el(`<div class="panel"><h3>Set / add budget</h3>
      <div class="grid-2">
        <div class="field"><label>Scope</label><select id="bscope"><option value="PATIENT">PATIENT</option><option value="CASE">CASE</option></select></div>
        <div class="field"><label>Case (if CASE scope)</label><select id="bcase"><option value="">—</option>${caseOpts}</select></div>
        <div class="field"><label>Approved amount (€)</label><input id="bamt" type="number" step="0.01" value="500" /></div>
        <div class="field"><label>Notes</label><input id="bnotes" /></div>
      </div>
      <button class="primary" id="bbtn">Save budget</button></div>`);
    budget.querySelector('#bbtn').onclick = async () => {
      try {
        const scope = budget.querySelector('#bscope').value;
        await api('/finance/budgets', {
          method: 'POST',
          body: {
            patientId: state.financePatientId,
            scope,
            caseId: scope === 'CASE' ? Number(budget.querySelector('#bcase').value) : undefined,
            approvedAmount: Number(budget.querySelector('#bamt').value),
            notes: budget.querySelector('#bnotes').value || undefined,
          },
        });
        state.notice = 'Budget saved.';
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(budget);

    const inv = el(`<div class="panel"><h3>Issue invoice</h3>
      <div class="grid-2">
        <div class="field"><label>Case (optional)</label><select id="icase"><option value="">—</option>${caseOpts}</select></div>
        <div class="field"><label>Total amount (€)</label><input id="iamt" type="number" step="0.01" value="100" /></div>
        <div class="field"><label>Notes</label><input id="inotes" /></div>
      </div>
      <button class="primary" id="ibtn">Issue invoice</button></div>`);
    inv.querySelector('#ibtn').onclick = async () => {
      try {
        const caseVal = inv.querySelector('#icase').value;
        const res = await api('/finance/invoices', {
          method: 'POST',
          body: {
            patientId: state.financePatientId,
            caseId: caseVal ? Number(caseVal) : undefined,
            totalAmount: Number(inv.querySelector('#iamt').value),
            notes: inv.querySelector('#inotes').value || undefined,
          },
        });
        state.notice = `Invoice ${res.invoice.invoice_number} issued.`;
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(inv);

    const pay = el(`<div class="panel"><h3>Record patient payment / refund / actual</h3>
      <div class="grid-2">
        <div class="field"><label>Type</label><select id="ttype"><option>PAYMENT</option><option>REFUND</option><option>ACTUAL</option></select></div>
        <div class="field"><label>Amount (€)</label><input id="tamt" type="number" step="0.01" value="50" /></div>
        <div class="field"><label>Case (optional / required for ACTUAL variance)</label><select id="tcase"><option value="">—</option>${caseOpts}</select></div>
        <div class="field"><label>Payment method</label><input id="tmethod" value="CARD" /></div>
        <div class="field"><label>Variance reason</label><input id="tvar" /></div>
        <div class="field"><label>Notes</label><input id="tnotes" /></div>
      </div>
      <button class="primary" id="tbtn">Record transaction</button></div>`);
    pay.querySelector('#tbtn').onclick = async () => {
      try {
        const caseVal = pay.querySelector('#tcase').value;
        const res = await api('/finance/transactions', {
          method: 'POST',
          body: {
            patientId: state.financePatientId,
            caseId: caseVal ? Number(caseVal) : undefined,
            transactionType: pay.querySelector('#ttype').value,
            amount: Number(pay.querySelector('#tamt').value),
            paymentMethod: pay.querySelector('#tmethod').value || undefined,
            varianceReason: pay.querySelector('#tvar').value || undefined,
            notes: pay.querySelector('#tnotes').value || undefined,
          },
        });
        state.notice = res.budgetWarning || `Recorded ${res.transaction.transaction_type} ${money(res.transaction.amount)}`;
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(pay);

    const approve = el(`<div class="panel"><h3>Approve completed case (for specialist pay)</h3>
      <div class="row">
        <select id="apcase">${patientCases.filter((c) => ['COMPLETED', 'CLOSED'].includes(c.status)).map((c) => `<option value="${c.case_id}">${esc(c.case_code)} (${esc(c.status)}${c.finance_approved ? ', already approved' : ''})</option>`).join('') || '<option value="">No COMPLETED cases</option>'}</select>
        <button class="primary" id="apbtn">Approve case</button>
      </div></div>`);
    approve.querySelector('#apbtn').onclick = async () => {
      try {
        const id = approve.querySelector('#apcase').value;
        if (!id) throw new Error('No completed case selected');
        await api(`/finance/cases/${id}/approve`, { method: 'POST', body: {} });
        state.notice = 'Case finance-approved.';
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(approve);

    const calc = el(`<div class="panel"><h3>Calculate specialist payment</h3>
      <div class="row">
        <select id="spcase">${patientCases.map((c) => `<option value="${c.case_id}">${esc(c.case_code)}</option>`).join('') || '<option value="">No cases</option>'}</select>
        <button class="primary" id="spbtn">Calculate</button>
      </div></div>`);
    calc.querySelector('#spbtn').onclick = async () => {
      try {
        const id = calc.querySelector('#spcase').value;
        if (!id) throw new Error('Select a case');
        const res = await api('/finance/specialist-payments/calculate', { method: 'POST', body: { caseId: Number(id) } });
        state.notice = `Calculated ${res.payment.payment_code}: ${money(res.payment.calculated_amount)}`;
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(calc);
  }

  const pays = el(`<div class="panel"><h3>Specialist payments</h3>
    <table><thead><tr><th>Code</th><th>Case</th><th>Specialist</th><th>Type</th><th>Amount</th><th>Status</th><th>Approver</th><th>Ref</th><th></th></tr></thead><tbody></tbody></table></div>`);
  (state.payments || []).forEach((p) => {
    const tr = el(`<tr>
      <td>${esc(p.payment_code)}</td><td>${esc(p.case_code)}</td><td>${esc(p.specialist_name)}</td>
      <td>${esc(p.calculation_type)}${p.rate_percent != null ? ` ${p.rate_percent}%` : ''}</td>
      <td>${money(p.calculated_amount)}</td><td>${esc(p.status)}</td>
      <td>${esc(p.approved_by_name || '—')}</td><td>${esc(p.payment_reference || '—')}</td>
      <td class="row"></td></tr>`);
    if (isFinanceWriter && !['PAID', 'CANCELLED'].includes(p.status)) {
      ['APPROVED', 'PAID', 'CANCELLED'].forEach((st) => {
        if (st === p.status) return;
        const b = el(`<button type="button">${st}</button>`);
        b.onclick = async () => {
          try {
            await api(`/finance/specialist-payments/${p.payment_id}/status`, {
              method: 'PATCH',
              body: { status: st, paymentReference: st === 'PAID' ? `REF-${Date.now()}` : undefined },
            });
            state.notice = `${p.payment_code} → ${st}`;
            await refreshPage();
          } catch (e) { showFormError(e.message); }
        };
        tr.querySelector('td:last-child').appendChild(b);
      });
    }
    pays.querySelector('tbody').appendChild(tr);
  });
  wrap.appendChild(pays);
  renderShell(wrap);
}

function renderReports() {
  stopLockPoll();
  const r = state.report || { cases: [], specialistPayments: [], from: state.reportFrom, to: state.reportTo };
  const panel = el(`<div class="panel"><h3>Case & period financial report</h3>
    <div class="row" style="margin-bottom:0.75rem">
      <div class="field" style="margin:0"><label>From</label><input id="rfrom" type="date" value="${esc(state.reportFrom)}" /></div>
      <div class="field" style="margin:0"><label>To</label><input id="rto" type="date" value="${esc(state.reportTo)}" /></div>
      <button class="primary" id="rgo" type="button">Apply</button>
    </div>
    <p class="muted">Showing ${esc(r.from || state.reportFrom)} → ${esc(r.to || state.reportTo)}</p>
    <table><thead><tr><th>Case</th><th>Patient</th><th>Status</th><th>Est</th><th>Act</th><th>Invoiced</th><th>Paid</th><th>Payout</th></tr></thead>
    <tbody>${(r.cases || []).map((c) => `<tr>
      <td>${esc(c.case_code)}</td><td>${esc(c.patient_code)}</td><td>${esc(c.status)}${c.finance_approved ? ' / approved' : ''}</td>
      <td>${money(c.estimated)}</td><td>${money(c.actual)}</td><td>${money(c.invoiced)}</td><td>${money(c.paid)}</td>
      <td>${c.payment_code ? `${esc(c.payment_code)} ${money(c.calculated_amount)}` : '—'}</td></tr>`).join('')}</tbody></table>
    <h3 style="margin-top:1rem">Specialist payments in period</h3>
    <table><thead><tr><th>Code</th><th>Case</th><th>Specialist</th><th>Amount</th><th>When</th><th>Status</th></tr></thead>
    <tbody>${(r.specialistPayments || []).map((p) => `<tr>
      <td>${esc(p.payment_code)}</td><td>${esc(p.case_code)}</td><td>${esc(p.specialist_name)}</td>
      <td>${money(p.calculated_amount)}</td><td>${new Date(p.calculated_at).toLocaleString()}</td><td>${esc(p.status)}</td></tr>`).join('')}</tbody></table>
  </div>`);
  panel.querySelector('#rgo').onclick = async () => {
    state.reportFrom = panel.querySelector('#rfrom').value;
    state.reportTo = panel.querySelector('#rto').value;
    await refreshPage();
  };
  renderShell(panel);
}

function renderAudit() {
  stopLockPoll();
  const wrap = el(`<div></div>`);
  if (state.user.role === 'SYSTEM_ADMIN') {
    const lease = (state.settings || []).find((s) => s.setting_key === 'lock_lease_minutes');
    wrap.appendChild(el(`<div class="panel"><h3>Specialties / departments</h3>
      <table><thead><tr><th>Code</th><th>Name</th><th>Department</th><th>Pay rule</th></tr></thead>
      <tbody>${(state.specialties || []).map((s) => `<tr>
        <td>${esc(s.code)}</td><td>${esc(s.name)}</td><td>${esc(s.department_name)}</td>
        <td>${esc(s.payment_calc_type)} ${s.payment_calc_type === 'PERCENTAGE' ? `${s.specialist_rate_percent}%` : money(s.fixed_fee_amount)}</td>
      </tr>`).join('')}</tbody></table>
    </div>`));

    const createSpec = el(`<div class="panel"><h3>Create specialty</h3>
      <div class="grid-2">
        <div class="field"><label>Code</label><input id="scode" placeholder="ORTHO" /></div>
        <div class="field"><label>Name</label><input id="sname" placeholder="Orthodontics" /></div>
        <div class="field"><label>Department</label><input id="sdept" placeholder="Dental" /></div>
        <div class="field"><label>Case prefix</label><input id="sprefix" placeholder="ORT" /></div>
        <div class="field"><label>Pay type</label><select id="spay"><option>PERCENTAGE</option><option>FIXED_FEE</option></select></div>
        <div class="field"><label>Rate % / fixed fee</label><input id="srate" type="number" value="60" /></div>
      </div>
      <button class="primary" id="sbtn">Create specialty</button></div>`);
    createSpec.querySelector('#sbtn').onclick = async () => {
      try {
        const pay = createSpec.querySelector('#spay').value;
        const rate = Number(createSpec.querySelector('#srate').value);
        await api('/admin/specialties', {
          method: 'POST',
          body: {
            code: createSpec.querySelector('#scode').value,
            name: createSpec.querySelector('#sname').value,
            departmentName: createSpec.querySelector('#sdept').value,
            caseCodePrefix: createSpec.querySelector('#sprefix').value,
            paymentCalcType: pay,
            ratePercent: pay === 'PERCENTAGE' ? rate : undefined,
            fixedFeeAmount: pay === 'FIXED_FEE' ? rate : undefined,
          },
        });
        state.notice = 'Specialty created.';
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(createSpec);

    const leaseForm = el(`<div class="panel"><h3>Lock lease minutes</h3>
      <p class="help">Current value: <strong>${esc(lease?.setting_value || '15')}</strong> (default 15). Uses PUT /api/admin/settings/lock_lease_minutes.</p>
      <div class="row">
        <input id="lease" type="number" min="1" max="240" value="${esc(lease?.setting_value || '15')}" style="max-width:120px" />
        <button class="primary" id="leaseBtn">Save lease</button>
      </div></div>`);
    leaseForm.querySelector('#leaseBtn').onclick = async () => {
      try {
        await api('/admin/settings/lock_lease_minutes', {
          method: 'PUT',
          body: { value: Number(leaseForm.querySelector('#lease').value) },
        });
        state.notice = 'Lock lease updated.';
        await refreshPage();
      } catch (e) { showFormError(e.message); }
    };
    wrap.appendChild(leaseForm);
  }

  const panel = el(`<div class="panel"><h3>Audit log</h3>
    <table><thead><tr><th>When</th><th>Actor</th><th>Entity</th><th>Action</th><th>Reason</th></tr></thead><tbody></tbody></table></div>`);
  state.auditLogs.forEach((a) => {
    panel.querySelector('tbody').appendChild(el(`<tr>
      <td>${new Date(a.occurred_at).toLocaleString()}</td>
      <td>${esc(a.actor_username || '—')}</td><td>${esc(a.entity_type)} ${esc(a.entity_id)}</td>
      <td>${esc(a.action)}</td><td>${esc(a.reason || '')}</td></tr>`));
  });
  wrap.appendChild(panel);
  renderShell(wrap);
}

function render() {
  if (!state.user) return renderLogin();
  if (state.page === 'patients') return renderPatients();
  if (state.page === 'patient') return renderPatientDetail();
  if (state.page === 'appointments') return renderAppointments();
  if (state.page === 'finance') return renderFinance();
  if (state.page === 'reports') return renderReports();
  if (state.page === 'audit') return renderAudit();
  return renderPatients();
}

boot();
