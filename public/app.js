const TOKEN_KEY = 'mcms_token';
const LOCK_KEY = 'mcms_locks';

const state = {
  user: null, page: 'patients', patients: [], patientDetail: null,
  appointments: [], specialists: [], payments: [], auditLogs: [],
  report: null, specialties: [], error: null, notice: null,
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
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.lockToken) headers['X-Lock-Token'] = options.lockToken;
  const res = await fetch(`/api${path}`, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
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
      state.patients = (await api('/patients')).patients;
    } else if (state.page === 'patient' && state.patientDetail) {
      state.patientDetail = await api(`/patients/${state.patientDetail.patient.patient_id}`);
    } else if (state.page === 'appointments') {
      const [a, s] = await Promise.all([api('/appointments'), api('/appointments/directory/specialists')]);
      state.appointments = a.appointments; state.specialists = s.specialists;
    } else if (state.page === 'finance') {
      const pats = await api('/patients');
      state.patients = pats.patients;
      state.payments = (await api('/finance/specialist-payments').catch(() => ({ payments: [] }))).payments || [];
      const john = pats.patients.find((p) => p.patient_code === 'PAT-0001');
      if (john) state.johnFinance = await api(`/finance/patients/${john.patient_id}/summary`);
    } else if (state.page === 'reports') {
      state.report = await api('/finance/reports?from=2026-01-01&to=2026-12-31');
    } else if (state.page === 'audit') {
      state.auditLogs = (await api('/admin/audit-logs?limit=50')).auditLogs;
      state.specialties = (await api('/admin/specialties')).specialties;
    }
  } catch (err) { state.error = err.message; }
  render();
}

function renderLogin() {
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
  [['receptionist','Reception'],['dr.brown','Dentist'],['dr.wilson','Podiatrist'],['finance','Finance'],['sysadmin','SysAdmin']]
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
  b.onclick = async () => { state.page = id; state.patientDetail = null; await refreshPage(); };
  return b;
}

function renderShell(content) {
  const root = document.getElementById('app'); root.innerHTML = '';
  const shell = el(`<div class="shell"><aside class="sidebar"></aside><main class="main" id="main"></main></div>`);
  const side = shell.querySelector('.sidebar');
  side.appendChild(el(`<h2>MCMS</h2>`));
  side.appendChild(el(`<div class="user">${state.user.fullName}<br>${state.user.role}</div>`));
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
  logout.onclick = async () => { try { await api('/auth/logout', { method: 'POST' }); } catch {} setToken(null); state.user = null; render(); };
  side.appendChild(logout);
  shell.querySelector('#main').appendChild(content);
  if (state.error) shell.querySelector('#main').prepend(el(`<div class="banner error">${state.error}</div>`));
  if (state.notice) { shell.querySelector('#main').prepend(el(`<div class="banner lock-free">${state.notice}</div>`)); state.notice = null; }
  root.appendChild(shell);
}

async function openPatient(id) {
  state.page = 'patient';
  state.patientDetail = await api(`/patients/${id}`);
  render();
}

function renderPatients() {
  const panel = el(`<div class="panel"><h3>Patients</h3>
    <div class="row" style="margin-bottom:0.75rem">
      <input id="q" placeholder="Search code / name / email" style="max-width:280px" />
      <button id="search">Search</button>
    </div>
    <div id="createBox"></div>
    <table><thead><tr><th>Code</th><th>Name</th><th>DOB</th><th>Contact</th></tr></thead><tbody id="tbody"></tbody></table></div>`);
  state.patients.forEach((p) => {
    const tr = el(`<tr><td><a href="#">${p.patient_code}</a></td><td>${p.full_name}</td><td>${String(p.date_of_birth).slice(0,10)}</td><td>${p.phone||''} ${p.email||''}</td></tr>`);
    tr.querySelector('a').onclick = (e) => { e.preventDefault(); openPatient(p.patient_id); };
    panel.querySelector('#tbody').appendChild(tr);
  });
  panel.querySelector('#search').onclick = async () => {
    state.patients = (await api(`/patients?q=${encodeURIComponent(panel.querySelector('#q').value.trim())}`)).patients; render();
  };
  if (['ADMIN_RECEPTIONIST', 'SYSTEM_ADMIN'].includes(state.user.role)) {
    const box = el(`<div class="panel" style="margin-top:0"><h3>Register patient</h3>
      <div class="grid-2">
        <div class="field"><label>Full name</label><input id="cn" /></div>
        <div class="field"><label>DOB</label><input id="cd" type="date" /></div>
        <div class="field"><label>Phone</label><input id="cp" /></div>
        <div class="field"><label>Email</label><input id="ce" /></div>
        <div class="field"><label>Emergency contact</label><input id="cem" /></div>
        <div class="field"><label>Medical notes</label><input id="cm" /></div>
      </div>
      <button class="primary" id="cbtn">Create</button></div>`);
    box.querySelector('#cbtn').onclick = async () => {
      try {
        const body = {
          fullName: box.querySelector('#cn').value, dateOfBirth: box.querySelector('#cd').value,
          phone: box.querySelector('#cp').value, email: box.querySelector('#ce').value,
          emergencyContact: box.querySelector('#cem').value, medicalNotes: box.querySelector('#cm').value,
        };
        const res = await api('/patients', { method: 'POST', body });
        state.notice = `Created ${res.patient.patient_code}`; await refreshPage();
      } catch (e) { state.error = e.message; render(); }
    };
    panel.querySelector('#createBox').appendChild(box);
  }
  renderShell(panel);
}

function renderPatientDetail() {
  const d = state.patientDetail; const p = d.patient; const lock = d.lock; const wrap = el(`<div></div>`);
  if (lock.isLocked) {
    const mine = lock.lockedByUserId === state.user.userId;
    wrap.appendChild(el(`<div class="banner ${mine ? 'lock-free' : 'lock-held'}">
      ${mine
        ? `You hold the edit lock until ${new Date(lock.expiresAt).toLocaleString()}.`
        : `In use by <strong>${lock.lockedByName}</strong> until ${new Date(lock.expiresAt).toLocaleString()}.
           <strong>Read-only viewing is allowed.</strong> Next steps: wait for release/expiry, or request access.`}
      ${lock.waitingRequests?.length ? `<div class="muted">Waiting requests: ${lock.waitingRequests.map((r) => r.requester_name).join(', ')}</div>` : ''}
    </div>`));
  } else {
    wrap.appendChild(el(`<div class="banner lock-free">No active lock — acquire before editing. Policy: read-only is allowed while another user holds the lock.</div>`));
  }

  const header = el(`<div class="panel"><div class="row" style="justify-content:space-between">
    <div><h3 style="margin:0">${p.full_name} <span class="muted">${p.patient_code}</span></h3>
      <div class="muted">DOB ${String(p.date_of_birth).slice(0,10)} · v${p.version} · ${p.phone||'—'} · ${p.email||'—'}</div>
      <div class="muted">Emergency: ${p.emergency_contact||'—'} · ${p.medical_notes||''}</div></div>
    <div class="row" id="lockActions"></div></div></div>`);
  const actions = header.querySelector('#lockActions');
  const canLock = ['ADMIN_RECEPTIONIST','DENTIST','PODIATRIST','OTHER_SPECIALIST','SYSTEM_ADMIN'].includes(state.user.role);
  if (canLock && !lock.isLocked) {
    const b = el(`<button class="primary" type="button">Acquire edit lock</button>`);
    b.onclick = async () => {
      try {
        const res = await api(`/patients/${p.patient_id}/lock/acquire`, { method:'POST', body:{} });
        setLockToken(p.patient_id, res.lock.lockToken); state.notice = 'Lock acquired.'; await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    actions.appendChild(b);
  }
  if (canLock && lock.isLocked && lock.lockedByUserId === state.user.userId) {
    const b = el(`<button type="button">Release lock</button>`);
    b.onclick = async () => {
      try {
        const token = getLocks()[p.patient_id] || lock.lockToken;
        await api(`/patients/${p.patient_id}/lock/release`, { method:'POST', lockToken: token, body:{ lockToken: token } });
        setLockToken(p.patient_id, null); state.notice = 'Lock released.'; await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    actions.appendChild(b);
  }
  if (canLock && lock.isLocked && lock.lockedByUserId !== state.user.userId) {
    const b = el(`<button type="button">Request access</button>`);
    b.onclick = async () => {
      try {
        const res = await api(`/patients/${p.patient_id}/lock/request`, { method:'POST', body:{ note: 'Please release when free' } });
        state.notice = res.message; await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    actions.appendChild(b);
  }
  const back = el(`<button type="button">Back</button>`);
  back.onclick = async () => { state.page = 'patients'; state.patientDetail = null; await refreshPage(); };
  actions.appendChild(back);
  wrap.appendChild(header);

  // Edit demographics when holding lock
  if (canLock && lock.isLocked && lock.lockedByUserId === state.user.userId && ['ADMIN_RECEPTIONIST','SYSTEM_ADMIN','DENTIST','PODIATRIST'].includes(state.user.role)) {
    const edit = el(`<div class="panel"><h3>Edit patient (locked)</h3>
      <div class="grid-2">
        <div class="field"><label>Phone</label><input id="eph" value="${p.phone||''}" /></div>
        <div class="field"><label>Email</label><input id="eem" value="${p.email||''}" /></div>
        <div class="field"><label>Emergency</label><input id="eec" value="${p.emergency_contact||''}" /></div>
        <div class="field"><label>Medical notes</label><input id="emn" value="${p.medical_notes||''}" /></div>
      </div><button class="primary" id="esave">Save</button></div>`);
    edit.querySelector('#esave').onclick = async () => {
      try {
        await api(`/patients/${p.patient_id}`, {
          method: 'PUT',
          lockToken: getLocks()[p.patient_id] || lock.lockToken,
          body: {
            phone: edit.querySelector('#eph').value, email: edit.querySelector('#eem').value,
            emergencyContact: edit.querySelector('#eec').value, medicalNotes: edit.querySelector('#emn').value,
            version: p.version,
          },
        });
        state.notice = 'Patient updated.'; await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    wrap.appendChild(edit);
  }

  const f = d.finance || {};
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
    <table style="margin-top:0.75rem"><thead><tr><th>Case</th><th>Est</th><th>Act</th><th>Var</th><th>Invoiced</th><th>Paid</th><th>Out</th></tr></thead>
    <tbody>${(d.caseFinance||[]).map((c)=>`<tr><td>${c.case_code}</td><td>${money(c.estimated)}</td><td>${money(c.actual)}</td><td>${money(c.variance)}</td><td>${money(c.invoiced)}</td><td>${money(c.paid)}</td><td>${money(c.outstanding)}</td></tr>`).join('')}</tbody></table>
  </div>`));

  const casesPanel = el(`<div class="panel"><h3>Cases</h3><table>
    <thead><tr><th>Code</th><th>Dept</th><th>Status</th><th>Fin. approved</th><th>Specialist</th><th>Diagnosis</th></tr></thead><tbody></tbody></table></div>`);
  d.cases.forEach((c) => {
    casesPanel.querySelector('tbody').appendChild(el(`<tr>
      <td>${c.case_code}</td><td>${c.department_name||c.specialty_name}</td><td>${c.status}</td>
      <td>${c.finance_approved ? 'Yes' : 'No'}</td><td>${c.specialist_name}</td><td>${c.primary_diagnosis||''}</td></tr>`));
  });
  wrap.appendChild(casesPanel);

  const clin = el(`<div class="panel"><h3>Clinical records (specialty-specific)</h3></div>`);
  d.clinicalRecords.forEach((r) => {
    clin.appendChild(el(`<div style="margin-bottom:0.75rem">
      <div><strong>${r.case_code}</strong> · ${String(r.visit_date).slice(0,10)} · ${r.specialty_code}</div>
      <div class="muted">${r.observations||''}</div>
      <div class="muted">Progress: ${r.progress_notes||'—'}</div>
      ${r.clinical_redacted
        ? '<div class="banner lock-held">Clinical specialty data hidden (cross-specialty isolation).</div>'
        : `<pre class="json">${JSON.stringify(r.specialty_data, null, 2)}</pre>`}
    </div>`));
  });
  wrap.appendChild(clin);

  // Specialty clinical form when holding lock as dentist/podiatrist
  if (lock.isLocked && lock.lockedByUserId === state.user.userId && ['DENTIST','PODIATRIST'].includes(state.user.role)) {
    const myCase = d.cases.find((c) => (state.user.role === 'DENTIST' ? c.specialty_code === 'DENTISTRY' : c.specialty_code === 'PODIATRY'));
    if (myCase) {
      const form = el(`<div class="panel"><h3>Add ${myCase.specialty_code} clinical note</h3>
        <div class="field"><label>Observations</label><input id="cobs" /></div>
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
              affected_teeth_fdi: form.querySelector('#teeth').value.split(',').map((s)=>s.trim()).filter(Boolean),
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
              doctorNotes: form.querySelector('#cprog').value,
              specialtyData,
            },
          });
          // Also patch progress via a second clinical write — progress_notes is on insert
          state.notice = 'Clinical record saved.'; await openPatient(p.patient_id);
        } catch (e) { state.error = e.message; render(); }
      };
      wrap.appendChild(form);
    }
  }

  const att = el(`<div class="panel"><h3>Attachments</h3>
    <table><thead><tr><th>File</th><th>Case</th><th>Category</th><th>Description</th><th>Uploader</th><th>Date</th></tr></thead><tbody></tbody></table>
    <div id="attUpload"></div></div>`);
  (d.attachments||[]).forEach((a) => {
    att.querySelector('tbody').appendChild(el(`<tr>
      <td>${a.file_name}</td><td>${a.case_code}</td><td>${a.category}</td>
      <td>${a.description||''}</td><td>${a.uploader_name||''}</td>
      <td>${new Date(a.uploaded_at).toLocaleString()}</td></tr>`));
  });
  if (lock.isLocked && lock.lockedByUserId === state.user.userId && ['DENTIST','PODIATRIST','SYSTEM_ADMIN'].includes(state.user.role)) {
    const up = el(`<div style="margin-top:0.75rem" class="grid-2">
      <div class="field"><label>Case</label><select id="acase">${d.cases.map((c)=>`<option value="${c.case_id}">${c.case_code}</option>`).join('')}</select></div>
      <div class="field"><label>Category</label><select id="acat"><option>XRAY</option><option>PHOTOGRAPH</option><option>REPORT</option><option>OTHER</option></select></div>
      <div class="field"><label>File name</label><input id="aname" value="note.txt" /></div>
      <div class="field"><label>Description</label><input id="adesc" /></div>
      <div class="field"><label>Text content</label><input id="abody" value="Demo attachment content" /></div>
    </div><button class="primary" id="aup">Upload</button>`);
    up.querySelector('#aup').onclick = async () => {
      try {
        const content = up.querySelector('#abody').value;
        const contentBase64 = btoa(content);
        await api(`/patients/${p.patient_id}/attachments`, {
          method: 'POST',
          lockToken: getLocks()[p.patient_id] || lock.lockToken,
          body: {
            caseId: Number(up.querySelector('#acase').value),
            category: up.querySelector('#acat').value,
            fileName: up.querySelector('#aname').value,
            description: up.querySelector('#adesc').value,
            contentBase64,
          },
        });
        state.notice = 'Attachment uploaded.'; await openPatient(p.patient_id);
      } catch (e) { state.error = e.message; render(); }
    };
    att.querySelector('#attUpload').appendChild(up);
  }
  wrap.appendChild(att);

  const ap = el(`<div class="panel"><h3>Appointments</h3><table>
    <thead><tr><th>Code</th><th>When</th><th>Dept</th><th>Type</th><th>Status</th><th>Reminder</th></tr></thead><tbody></tbody></table></div>`);
  d.appointments.forEach((a) => {
    ap.querySelector('tbody').appendChild(el(`<tr>
      <td>${a.appointment_code}</td><td>${new Date(a.scheduled_start).toLocaleString()}</td>
      <td>${a.department_name||''}</td><td>${a.appointment_type}</td><td>${a.status}</td>
      <td>${a.reminder_channel||'—'} / ${a.reminder_lead_minutes||'?'}m / ${a.reminder_status}</td></tr>`));
  });
  wrap.appendChild(ap);
  renderShell(wrap);
}

function renderAppointments() {
  const panel = el(`<div class="panel"><h3>Appointments</h3>
    <div class="row" style="margin-bottom:0.75rem">
      <button class="primary" id="dispatch" type="button">Dispatch mock reminders</button>
    </div>
    <table><thead><tr><th>Code</th><th>Patient</th><th>Specialist</th><th>Dept</th><th>When</th><th>Status</th><th>Reminder</th><th></th></tr></thead>
    <tbody></tbody></table>
    <div id="sched"></div></div>`);
  state.appointments.forEach((a) => {
    const tr = el(`<tr>
      <td>${a.appointment_code}</td><td>${a.patient_code} ${a.patient_name}</td>
      <td>${a.specialist_name}</td><td>${a.department_name||a.specialty_code||''}</td>
      <td>${new Date(a.scheduled_start).toLocaleString()}</td><td>${a.status}</td>
      <td>${a.reminder_channel||'—'} / ${a.reminder_lead_minutes}m / ${a.reminder_status}</td>
      <td class="row"></td></tr>`);
    if (['ADMIN_RECEPTIONIST','SYSTEM_ADMIN'].includes(state.user.role) && !['CANCELLED','COMPLETED'].includes(a.status)) {
      const cancel = el(`<button type="button">Cancel</button>`);
      cancel.onclick = async () => {
        await api(`/appointments/${a.appointment_id}/status`, { method:'PATCH', body:{ status:'CANCELLED' } });
        state.notice = `Cancelled ${a.appointment_code}`; await refreshPage();
      };
      const resched = el(`<button type="button">+1h</button>`);
      resched.onclick = async () => {
        try {
          const next = new Date(new Date(a.scheduled_start).getTime() + 3600000).toISOString();
          await api(`/appointments/${a.appointment_id}/reschedule`, { method:'PATCH', body:{ scheduledStart: next } });
          state.notice = `Rescheduled ${a.appointment_code}`; await refreshPage();
        } catch (e) { state.error = e.message; render(); }
      };
      tr.querySelector('td:last-child').appendChild(resched);
      tr.querySelector('td:last-child').appendChild(cancel);
    }
    panel.querySelector('tbody').appendChild(tr);
  });
  panel.querySelector('#dispatch').onclick = async () => {
    try {
      const res = await api('/appointments/reminders/dispatch', { method:'POST', body:{} });
      state.notice = `Dispatched ${res.dispatched} mock reminder(s).`; await refreshPage();
    } catch (e) { state.error = e.message; render(); }
  };
  if (['ADMIN_RECEPTIONIST','SYSTEM_ADMIN'].includes(state.user.role)) {
    const sched = el(`<div class="panel"><h3>Schedule appointment</h3>
      <div class="grid-2">
        <div class="field"><label>Patient id</label><input id="spid" placeholder="1" /></div>
        <div class="field"><label>Specialist</label><select id="ssp">${state.specialists.map((s)=>`<option value="${s.specialist_id}">${s.full_name} (${s.specialty_code})</option>`).join('')}</select></div>
        <div class="field"><label>Start (ISO)</label><input id="sst" value="${new Date(Date.now()+86400000).toISOString().slice(0,16)}" type="datetime-local" /></div>
        <div class="field"><label>Duration min</label><input id="sdur" value="30" /></div>
        <div class="field"><label>Type</label><input id="stype" value="Consultation" /></div>
        <div class="field"><label>Reminder lead (min)</label><input id="slead" value="1440" /></div>
      </div><button class="primary" id="sbtn">Create</button></div>`);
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
            reminderChannel: 'EMAIL',
          },
        });
        state.notice = 'Appointment created.'; await refreshPage();
      } catch (e) { state.error = e.message; render(); }
    };
    panel.querySelector('#sched').appendChild(sched);
  }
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
        <span>Invoiced ${money(s.total_invoiced)}</span>
        <span>Paid ${money(s.total_paid)}</span>
        <span><strong>Outstanding ${money(s.outstanding_balance)}</strong></span>
      </div>
      <table style="margin-top:0.75rem"><thead><tr><th>Case</th><th>Est</th><th>Act</th><th>Var</th><th>Invoiced</th><th>Paid</th></tr></thead>
      <tbody>${(state.johnFinance.caseFinance||[]).map((c)=>`<tr><td>${c.case_code}</td><td>${money(c.estimated)}</td><td>${money(c.actual)}</td><td>${money(c.variance)}</td><td>${money(c.invoiced)}</td><td>${money(c.paid)}</td></tr>`).join('')}</tbody></table>
    </div>`));
  }
  const pays = el(`<div class="panel"><h3>Specialist payments</h3>
    <table><thead><tr><th>Code</th><th>Case</th><th>Specialist</th><th>Type</th><th>Amount</th><th>Status</th><th>Approver</th><th>Ref</th></tr></thead><tbody></tbody></table></div>`);
  (state.payments||[]).forEach((p) => {
    pays.querySelector('tbody').appendChild(el(`<tr>
      <td>${p.payment_code}</td><td>${p.case_code}</td><td>${p.specialist_name}</td>
      <td>${p.calculation_type}${p.rate_percent!=null?` ${p.rate_percent}%`:''}</td>
      <td>${money(p.calculated_amount)}</td><td>${p.status}</td>
      <td>${p.approved_by_name||'—'}</td><td>${p.payment_reference||'—'}</td></tr>`));
  });
  wrap.appendChild(pays);
  renderShell(wrap);
}

function renderReports() {
  const r = state.report || { cases: [], specialistPayments: [] };
  const panel = el(`<div class="panel"><h3>Case & period financial report (2026)</h3>
    <table><thead><tr><th>Case</th><th>Patient</th><th>Status</th><th>Est</th><th>Act</th><th>Invoiced</th><th>Paid</th><th>Payout</th></tr></thead>
    <tbody>${r.cases.map((c)=>`<tr>
      <td>${c.case_code}</td><td>${c.patient_code}</td><td>${c.status}${c.finance_approved?' / approved':''}</td>
      <td>${money(c.estimated)}</td><td>${money(c.actual)}</td><td>${money(c.invoiced)}</td><td>${money(c.paid)}</td>
      <td>${c.payment_code?`${c.payment_code} ${money(c.calculated_amount)}`:'—'}</td></tr>`).join('')}</tbody></table>
    <h3 style="margin-top:1rem">Specialist payments in period</h3>
    <table><thead><tr><th>Code</th><th>Case</th><th>Specialist</th><th>Amount</th><th>When</th><th>Status</th></tr></thead>
    <tbody>${r.specialistPayments.map((p)=>`<tr>
      <td>${p.payment_code}</td><td>${p.case_code}</td><td>${p.specialist_name}</td>
      <td>${money(p.calculated_amount)}</td><td>${new Date(p.calculated_at).toLocaleString()}</td><td>${p.status}</td></tr>`).join('')}</tbody></table>
  </div>`);
  renderShell(panel);
}

function renderAudit() {
  const wrap = el(`<div></div>`);
  if (state.user.role === 'SYSTEM_ADMIN') {
    wrap.appendChild(el(`<div class="panel"><h3>Specialties / departments</h3>
      <table><thead><tr><th>Code</th><th>Name</th><th>Department</th><th>Pay rule</th></tr></thead>
      <tbody>${(state.specialties||[]).map((s)=>`<tr>
        <td>${s.code}</td><td>${s.name}</td><td>${s.department_name}</td>
        <td>${s.payment_calc_type} ${s.payment_calc_type==='PERCENTAGE'?s.specialist_rate_percent+'%':money(s.fixed_fee_amount)}</td>
      </tr>`).join('')}</tbody></table>
      <p class="muted">Lock lease minutes are stored in system_settings (default 15). Sysadmin can PATCH /api/admin/settings/lock_lease_minutes.</p>
    </div>`));
  }
  const panel = el(`<div class="panel"><h3>Audit log</h3>
    <table><thead><tr><th>When</th><th>Actor</th><th>Entity</th><th>Action</th><th>Reason</th></tr></thead><tbody></tbody></table></div>`);
  state.auditLogs.forEach((a) => {
    panel.querySelector('tbody').appendChild(el(`<tr>
      <td>${new Date(a.occurred_at).toLocaleString()}</td>
      <td>${a.actor_username||'—'}</td><td>${a.entity_type} ${a.entity_id}</td>
      <td>${a.action}</td><td>${a.reason||''}</td></tr>`));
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
