import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Unlock,
  ShieldAlert,
  Clock,
  FilePlus2,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Paperclip,
  Receipt,
  Stethoscope,
} from 'lucide-react';
import { apiRequest, formatDate, formatDateTime, formatEuro, getStoredToken } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { DentalChart } from '../components/DentalChart.jsx';
import { PodiatryDiagram } from '../components/PodiatryDiagram.jsx';
import { DynamicSpecialtyForm } from '../components/DynamicSpecialtyForm.jsx';

export function PatientDetailPage({ patientId, user, onBack }) {
  const [data, setData] = useState(null);
  const [selectedCaseId, setSelectedCaseId] = useState(null);
  const [caseDetail, setCaseDetail] = useState(null);
  const [lockToken, setLockToken] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [budgetWarning, setBudgetWarning] = useState(null);

  // Patient demographics edit state
  const [editPatientMode, setEditPatientMode] = useState(false);
  const [patientForm, setPatientForm] = useState({});

  // New case modal/panel
  const [showNewCase, setShowNewCase] = useState(false);
  const [newCaseDiagnosis, setNewCaseDiagnosis] = useState('');

  // New clinical record form
  const [showNewRecord, setShowNewRecord] = useState(false);
  const [recordForm, setRecordForm] = useState({
    clinicalObservations: '',
    doctorNotes: '',
    // Dental
    affectedTeethFdi: [],
    dentalTreatmentType: 'Dental restoration',
    radiographFindings: '',
    periodontalNotes: '',
    // Podiatry
    affectedArea: 'RIGHT_FOOT',
    podiatryTreatmentType: 'Physical therapy',
    gaitAssessment: '',
    pressureDistribution: '',
    mobilityAssessment: '',
    skinAssessment: '',
    nailAssessment: '',
    footDiagramAnnotations: {},
    // Dynamic
    specialtyData: {},
  });

  // New treatment plan
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [planForm, setPlanForm] = useState({
    summary: '',
    plannedSessions: 1,
    estimatedCost: '',
  });

  // New actual cost
  const [showNewActual, setShowNewActual] = useState(false);
  const [actualForm, setActualForm] = useState({
    description: '',
    actualAmount: '',
    varianceReason: '',
  });

  // Upload attachment
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadCategory, setUploadCategory] = useState('XRAY');
  const [uploadDesc, setUploadDesc] = useState('');

  // Admin override modal
  const [overrideReason, setOverrideReason] = useState('');
  const [showOverride, setShowOverride] = useState(false);

  const lockStorageKey = `mcms_lock_${user.userId}_${patientId}`;
  const isSpecialist = ['DENTIST', 'PODIATRIST', 'OTHER_SPECIALIST'].includes(user.roleCode);
  const isFinance = user.roleCode === 'FINANCE_ACCOUNTANT';
  const isSysAdmin = user.roleCode === 'SYSTEM_ADMIN';
  const isAdminRec = user.roleCode === 'ADMIN_RECEPTIONIST';

  const loadPatient = async () => {
    try {
      const res = await apiRequest(`/patients/${patientId}`);
      setData(res);
      setPatientForm({
        firstName: res.patient.first_name || '',
        lastName: res.patient.last_name || '',
        dateOfBirth: res.patient.date_of_birth ? String(res.patient.date_of_birth).slice(0, 10) : '',
        phone: res.patient.phone || '',
        email: res.patient.email || '',
        address: res.patient.address || '',
        emergencyContactName: res.patient.emergency_contact_name || '',
        emergencyContactPhone: res.patient.emergency_contact_phone || '',
        generalMedicalNotes: res.patient.general_medical_notes || '',
      });
      if (!selectedCaseId && res.cases.length > 0) {
        setSelectedCaseId(res.cases[0].case_id);
      }

      // Restore stored token only if server confirms this user holds the active lock
      const active = res.lockStatus?.activeLock;
      if (active && Number(active.lockedByUserId) === Number(user.userId)) {
        const saved = sessionStorage.getItem(lockStorageKey);
        if (saved) setLockToken(saved);
      } else {
        sessionStorage.removeItem(lockStorageKey);
        setLockToken(null);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const loadCase = async (cid) => {
    if (!cid) {
      setCaseDetail(null);
      return;
    }
    try {
      const res = await apiRequest(`/cases/${cid}`);
      setCaseDetail(res);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadPatient();
  }, [patientId, user.userId]);

  useEffect(() => {
    if (selectedCaseId) {
      loadCase(selectedCaseId);
    }
  }, [selectedCaseId]);

  const activeLock = data?.lockStatus?.activeLock || null;
  const userHoldsLock = Boolean(activeLock && Number(activeLock.lockedByUserId) === Number(user.userId) && lockToken);
  const lockedByOther = Boolean(activeLock && Number(activeLock.lockedByUserId) !== Number(user.userId));

  // Periodic lock lease heartbeat every 4 minutes while holding lock
  useEffect(() => {
    if (!userHoldsLock || !lockToken) return;
    const timer = setInterval(() => {
      apiRequest(`/patients/${patientId}/lock/renew`, {
        method: 'POST',
        body: { lockToken },
      })
        .then((r) => {
          if (r.lock) loadPatient();
        })
        .catch(() => {
          sessionStorage.removeItem(lockStorageKey);
          setLockToken(null);
          loadPatient();
        });
    }, 4 * 60 * 1000);
    return () => clearInterval(timer);
  }, [userHoldsLock, lockToken, patientId]);

  const handleAcquireLock = async () => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest(`/patients/${patientId}/lock/acquire`, { method: 'POST', body: {} });
      sessionStorage.setItem(lockStorageKey, res.lock.lock_token);
      setLockToken(res.lock.lock_token);
      setNotice('Edit lock acquired (15-minute lease). You now have exclusive write access.');
      await loadPatient();
    } catch (err) {
      setError(err.message);
      await loadPatient();
    }
  };

  const handleRenewLock = async () => {
    setError('');
    try {
      await apiRequest(`/patients/${patientId}/lock/renew`, {
        method: 'POST',
        body: { lockToken },
      });
      setNotice('Edit lock lease renewed for 15 minutes.');
      await loadPatient();
    } catch (err) {
      setError(err.message);
      await loadPatient();
    }
  };

  const handleReleaseLock = async () => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/patients/${patientId}/lock/release`, {
        method: 'POST',
        body: { lockToken },
      });
      sessionStorage.removeItem(lockStorageKey);
      setLockToken(null);
      setEditPatientMode(false);
      setNotice('Edit lock released. Record returned to read-only mode.');
      await loadPatient();
    } catch (err) {
      setError(err.message);
      await loadPatient();
    }
  };

  const handleRequestAccess = async () => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/patients/${patientId}/lock/request`, {
        method: 'POST',
        body: { note: `${user.fullName} requested edit access.` },
      });
      setNotice('Access request logged in the waiting queue.');
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleOverrideLock = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest(`/patients/${patientId}/lock/override`, {
        method: 'POST',
        body: { reason: overrideReason },
      });
      setShowOverride(false);
      setOverrideReason('');
      setNotice('Active lock force-overridden and logged in AuditLog.');
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSavePatient = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const body = isSpecialist
        ? { version: data.patient.version, generalMedicalNotes: patientForm.generalMedicalNotes }
        : { version: data.patient.version, ...patientForm };
      await apiRequest(`/patients/${patientId}`, {
        method: 'PATCH',
        lockToken,
        body,
      });
      setEditPatientMode(false);
      setNotice('Patient record updated cleanly.');
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateCase = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await apiRequest('/cases', {
        method: 'POST',
        lockToken,
        body: {
          patientId: Number(patientId),
          primaryDiagnosis: newCaseDiagnosis,
        },
      });
      setShowNewCase(false);
      setNewCaseDiagnosis('');
      setNotice(`Created clinical case ${res.clinicalCase.case_code}.`);
      await loadPatient();
      setSelectedCaseId(res.clinicalCase.case_id);
      await loadCase(res.clinicalCase.case_id);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateRecord = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const sc = caseDetail.clinicalCase.specialty_code;
    try {
      const body = {
        clinicalObservations: recordForm.clinicalObservations,
        doctorNotes: recordForm.doctorNotes,
      };
      if (sc === 'DENTISTRY') {
        body.dentalDetails = {
          affectedTeethFdi: recordForm.affectedTeethFdi,
          treatmentType: recordForm.dentalTreatmentType,
          odontogramAnnotations: Object.fromEntries(
            recordForm.affectedTeethFdi.map((t) => [t, { status: 'NOTED' }])
          ),
          radiographFindings: recordForm.radiographFindings,
          periodontalNotes: recordForm.periodontalNotes,
        };
      } else if (sc === 'PODIATRY') {
        body.podiatryDetails = {
          affectedArea: recordForm.affectedArea,
          treatmentType: recordForm.podiatryTreatmentType,
          gaitAssessment: recordForm.gaitAssessment,
          pressureDistribution: recordForm.pressureDistribution,
          mobilityAssessment: recordForm.mobilityAssessment,
          skinAssessment: recordForm.skinAssessment,
          nailAssessment: recordForm.nailAssessment,
          footDiagramAnnotations: recordForm.footDiagramAnnotations,
        };
      } else {
        body.specialtyData = recordForm.specialtyData;
      }

      await apiRequest(`/cases/${selectedCaseId}/records`, {
        method: 'POST',
        lockToken,
        body,
      });
      setShowNewRecord(false);
      setNotice('Specialty clinical record documented.');
      await loadCase(selectedCaseId);
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreatePlan = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBudgetWarning(null);
    try {
      const res = await apiRequest(`/cases/${selectedCaseId}/treatment-plans`, {
        method: 'POST',
        lockToken,
        body: {
          summary: planForm.summary,
          plannedSessions: Number(planForm.plannedSessions),
          estimatedCost: Number(planForm.estimatedCost),
        },
      });
      setShowNewPlan(false);
      setPlanForm({ summary: '', plannedSessions: 1, estimatedCost: '' });
      if (res.budgetWarning) {
        setBudgetWarning(res.budgetWarning);
      }
      setNotice('Treatment plan & cost estimate recorded.');
      await loadCase(selectedCaseId);
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateActualCost = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBudgetWarning(null);
    try {
      const res = await apiRequest(`/cases/${selectedCaseId}/actual-costs`, {
        method: 'POST',
        lockToken,
        body: {
          description: actualForm.description,
          actualAmount: Number(actualForm.actualAmount),
          varianceReason: actualForm.varianceReason || null,
        },
      });
      setShowNewActual(false);
      setActualForm({ description: '', actualAmount: '', varianceReason: '' });
      if (res.budgetWarning) {
        setBudgetWarning(res.budgetWarning);
      }
      setNotice('Actual delivered cost recorded.');
      await loadCase(selectedCaseId);
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCaseStatusChange = async (newStatus) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/cases/${selectedCaseId}`, {
        method: 'PATCH',
        lockToken,
        body: {
          version: caseDetail.clinicalCase.version,
          status: newStatus,
        },
      });
      setNotice(`Case status transitioned to ${newStatus}.`);
      await loadCase(selectedCaseId);
      await loadPatient();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUploadAttachment = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('category', uploadCategory);
      fd.append('description', uploadDesc);
      await apiRequest(`/cases/${selectedCaseId}/attachments`, {
        method: 'POST',
        lockToken,
        body: fd,
        isFormData: true,
      });
      setUploadFile(null);
      setUploadDesc('');
      setNotice('Attachment uploaded with SHA-256 verification.');
      await loadCase(selectedCaseId);
    } catch (err) {
      setError(err.message);
    }
  };

  const activeCase = caseDetail?.clinicalCase;
  const canEditActiveCase = useMemo(() => {
    if (!activeCase || !userHoldsLock || !isSpecialist) return false;
    return Number(activeCase.responsible_specialist_id) === Number(user.specialistId);
  }, [activeCase, userHoldsLock, isSpecialist, user.specialistId]);

  if (!data) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
          <ArrowLeft className="w-4 h-4" /> Back to Patients
        </button>
        {error ? <div className="p-4 rounded-lg bg-rose-50 text-rose-700 text-sm">{error}</div> : <div className="text-sm text-slate-500">Loading patient profile...</div>}
      </div>
    );
  }

  const { patient, lockStatus, appointments, cases, financialSummary } = data;
  const tokenParam = encodeURIComponent(getStoredToken() || '');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4 text-slate-700" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                {patient.patient_code}
              </span>
              <h1 className="text-2xl font-bold text-slate-900">
                {patient.first_name} {patient.last_name}
              </h1>
              <span className="text-xs text-slate-400 font-mono">v{patient.version}</span>
            </div>
            <p className="text-xs text-slate-500">
              DOB {formatDate(patient.date_of_birth)} · Registered {formatDate(patient.registration_date)}
              {patient.phone ? ` · ${patient.phone}` : ''}
              {patient.email ? ` · ${patient.email}` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Prominent Lock Banner (Appendix G + Read-Only While Locked Policy) */}
      <div
        className={`rounded-xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
          userHoldsLock
            ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
            : lockedByOther
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-slate-100 border-slate-300 text-slate-800'
        }`}
      >
        <div className="flex items-start gap-3">
          {userHoldsLock ? (
            <Unlock className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          ) : lockedByOther ? (
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          ) : (
            <Lock className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
          )}
          <div className="text-sm">
            {userHoldsLock ? (
              <>
                <div className="font-semibold">Edit Lock Held by You (Write Mode Enabled)</div>
                <div className="text-xs text-emerald-800 flex items-center gap-1 mt-0.5">
                  <Clock className="w-3.5 h-3.5" />
                  Lease expires at {formatDateTime(activeLock.expiresAt)} · Token {String(lockToken).slice(0, 8)}...
                </div>
              </>
            ) : lockedByOther ? (
              <>
                <div className="font-semibold">
                  Record Locked by {activeLock.lockedByName} (Read-Only Access Active)
                </div>
                <div className="text-xs text-amber-900 mt-0.5">
                  This patient&apos;s record is currently being edited by {activeLock.lockedByName} until{' '}
                  {formatDateTime(activeLock.expiresAt)}. You have read-only access; please wait until the record becomes available or request access.
                </div>
                {lockStatus.waitingRequests?.length > 0 && (
                  <div className="text-xs text-amber-800 mt-1">
                    Waiting queue: {lockStatus.waitingRequests.map((r) => r.requested_by_name).join(', ')}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="font-semibold">Read-Only View Mode</div>
                <div className="text-xs text-slate-600 mt-0.5">
                  No active edit lock. {isFinance ? 'Finance role has read-only access to patient demographics.' : 'Acquire the 15-minute edit lock to update demographics, cases, or treatment plans.'}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isFinance && !userHoldsLock && !lockedByOther && (
            <button
              type="button"
              onClick={handleAcquireLock}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm"
            >
              <Lock className="w-3.5 h-3.5" /> Acquire Edit Lock (15 min)
            </button>
          )}
          {userHoldsLock && (
            <>
              <button
                type="button"
                onClick={handleRenewLock}
                className="px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-800 hover:bg-emerald-100 text-xs font-medium"
              >
                Renew Lease
              </button>
              <button
                type="button"
                onClick={handleReleaseLock}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
              >
                Release Lock
              </button>
            </>
          )}
          {lockedByOther && !isFinance && (
            <button
              type="button"
              onClick={handleRequestAccess}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              Request Access
            </button>
          )}
          {lockedByOther && isSysAdmin && (
            <button
              type="button"
              onClick={() => setShowOverride(!showOverride)}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
            >
              Force Override Lock
            </button>
          )}
        </div>
      </div>

      {showOverride && isSysAdmin && (
        <form onSubmit={handleOverrideLock} className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-end">
          <div className="flex-1 w-full">
            <label className="block text-xs font-semibold text-rose-900 mb-1">Mandatory Emergency Override Reason (Audited)</label>
            <input
              required
              minLength={5}
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g., Clinician session abandoned during urgent consultation"
              className="w-full rounded-lg border border-rose-300 px-3 py-1.5 text-sm bg-white"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-rose-700 text-white text-xs font-semibold">
            Confirm Override
          </button>
        </form>
      )}

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-700">{error}</div>}
      {notice && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}
      {budgetWarning && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 space-y-1">
          <div className="font-semibold text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" /> Budget Overrun Warning
          </div>
          <ul className="list-disc pl-5 text-xs space-y-0.5">
            {budgetWarning.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      {/* Top Grid: Patient Summary + Consolidated Financial Summary (Appendix E) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Patient Details & Medical Notes</h2>
            {!isFinance && (
              <button
                type="button"
                disabled={!userHoldsLock}
                onClick={() => setEditPatientMode(!editPatientMode)}
                className="px-3 py-1 rounded-lg border border-slate-300 text-xs font-medium disabled:opacity-40"
              >
                {editPatientMode ? 'Cancel Edit' : 'Edit Info'}
              </button>
            )}
          </div>

          {!editPatientMode ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div><span className="text-xs text-slate-500 block">Address</span>{patient.address || '—'}</div>
              <div>
                <span className="text-xs text-slate-500 block">Emergency Contact</span>
                {patient.emergency_contact_name || '—'} {patient.emergency_contact_phone ? `(${patient.emergency_contact_phone})` : ''}
              </div>
              {!isFinance && (
                <div className="sm:col-span-2 bg-slate-50 rounded-lg p-3 border border-slate-200">
                  <span className="text-xs font-semibold text-slate-600 block mb-1">General Medical Information / Allergies</span>
                  <div className="text-sm text-slate-800">{patient.general_medical_notes || 'None recorded.'}</div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSavePatient} className="space-y-3">
              {!isSpecialist && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">First Name</label>
                    <input value={patientForm.firstName} onChange={(e) => setPatientForm({ ...patientForm, firstName: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Last Name</label>
                    <input value={patientForm.lastName} onChange={(e) => setPatientForm({ ...patientForm, lastName: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Phone</label>
                    <input value={patientForm.phone} onChange={(e) => setPatientForm({ ...patientForm, phone: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Email</label>
                    <input value={patientForm.email} onChange={(e) => setPatientForm({ ...patientForm, email: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
                    <input value={patientForm.address} onChange={(e) => setPatientForm({ ...patientForm, address: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">General Medical Notes</label>
                <textarea rows="2" value={patientForm.generalMedicalNotes}
                  onChange={(e) => setPatientForm({ ...patientForm, generalMedicalNotes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                  Save Changes (v{patient.version})
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Consolidated Patient Financial Summary (Appendix E) */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-3">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-emerald-600" /> Consolidated Financial Summary
          </h2>
          {financialSummary ? (
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Approved Patient Budget</span><span className="font-semibold">{formatEuro(financialSummary.approved_patient_budget)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Total Estimated Cost</span><span>{formatEuro(financialSummary.total_estimated_cost)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Total Actual Cost</span><span className="font-medium">{formatEuro(financialSummary.total_actual_cost)}</span></div>
              <div className="flex justify-between border-t pt-1.5"><span className="text-slate-600 font-medium">Remaining Budget</span><span className="font-bold text-emerald-700">{formatEuro(financialSummary.remaining_budget)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Total Invoiced</span><span>{formatEuro(financialSummary.total_invoiced)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Total Paid</span><span>{formatEuro(financialSummary.total_amount_paid)}</span></div>
              <div className="flex justify-between border-t pt-1.5"><span className="text-slate-700 font-semibold">Outstanding Balance</span><span className="font-bold text-amber-700">{formatEuro(financialSummary.outstanding_balance)}</span></div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">No financial data.</div>
          )}
        </div>
      </div>

      {/* Cases Section */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-blue-600" /> Specialty Clinical Cases ({cases.length})
          </h2>
          {isSpecialist && (
            <button
              type="button"
              disabled={!userHoldsLock}
              onClick={() => setShowNewCase(!showNewCase)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold disabled:opacity-40"
            >
              <FilePlus2 className="w-3.5 h-3.5" /> New {user.specialtyName} Case
            </button>
          )}
        </div>

        {showNewCase && userHoldsLock && (
          <form onSubmit={handleCreateCase} className="p-4 bg-blue-50/50 border-b border-blue-100 flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Diagnosis ({user.specialtyName}) *</label>
              <input
                required
                value={newCaseDiagnosis}
                onChange={(e) => setNewCaseDiagnosis(e.target.value)}
                placeholder="e.g., Dental caries on teeth 16, 17"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
              />
            </div>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold">
              Create Case
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-4">
          {/* Case Selector Sidebar */}
          <div className="border-r border-slate-200 divide-y divide-slate-100">
            {cases.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No cases recorded yet.</div>
            ) : (
              cases.map((c) => {
                const selected = Number(selectedCaseId) === Number(c.case_id);
                return (
                  <button
                    key={c.case_id}
                    type="button"
                    onClick={() => setSelectedCaseId(c.case_id)}
                    className={`w-full text-left p-4 transition ${selected ? 'bg-blue-50 border-l-4 border-l-blue-600' : 'hover:bg-slate-50'}`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-sm text-slate-900">{c.case_code}</span>
                      <StatusBadge status={c.status} />
                    </div>
                    <div className="text-xs font-medium text-slate-700">{c.specialty_name}</div>
                    <div className="text-[11px] text-slate-500">{c.specialist_name}</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      Est {formatEuro(c.financials.estimated_cost)} · Act {formatEuro(c.financials.actual_cost)}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Case Workspace */}
          <div className="lg:col-span-3 p-5 space-y-5">
            {!activeCase ? (
              <div className="text-sm text-slate-500">Select a clinical case on the left to inspect details.</div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">{activeCase.case_code} — {activeCase.specialty_name}</h3>
                      <StatusBadge status={activeCase.status} />
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Responsible: {activeCase.specialist_name} · Opened {formatDate(activeCase.opened_date)}
                      {activeCase.completed_date ? ` · Completed ${formatDate(activeCase.completed_date)}` : ''}
                    </div>
                    {activeCase.clinical_access === 'FULL_OWN_SPECIALTY' ? (
                      <div className="text-sm text-slate-800 mt-2">
                        <span className="font-semibold">Diagnosis:</span> {activeCase.primary_diagnosis}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 italic mt-2">
                        Clinical diagnosis, specialty notes, and attachments are restricted to {activeCase.specialty_name} specialists (metadata-only boundary).
                      </div>
                    )}
                  </div>

                  {canEditActiveCase && (
                    <div className="flex flex-wrap gap-2">
                      {['OPEN', 'IN_PROGRESS'].includes(activeCase.status) && (
                        <button
                          type="button"
                          onClick={() => handleCaseStatusChange('COMPLETED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Mark Completed
                        </button>
                      )}
                      {activeCase.status === 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => handleCaseStatusChange('SUBMITTED_FOR_AUDIT')}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                        >
                          Submit for Finance Audit
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Estimates vs Actuals */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold text-sm text-slate-900">
                        Treatment Plans & Estimates ({formatEuro(activeCase.estimated_cost)})
                      </h4>
                      {canEditActiveCase && (
                        <button
                          type="button"
                          onClick={() => setShowNewPlan(!showNewPlan)}
                          className="text-xs text-blue-600 font-medium hover:underline"
                        >
                          + Add Estimate
                        </button>
                      )}
                    </div>
                    {showNewPlan && canEditActiveCase && (
                      <form onSubmit={handleCreatePlan} className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                        <input required placeholder="Proposed procedures summary" value={planForm.summary}
                          onChange={(e) => setPlanForm({ ...planForm, summary: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs" />
                        <div className="grid grid-cols-2 gap-2">
                          <input type="number" min="1" placeholder="Sessions" value={planForm.plannedSessions}
                            onChange={(e) => setPlanForm({ ...planForm, plannedSessions: e.target.value })}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs" />
                          <input type="number" min="0" step="0.01" required placeholder="Estimate (€)" value={planForm.estimatedCost}
                            onChange={(e) => setPlanForm({ ...planForm, estimatedCost: e.target.value })}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs" />
                        </div>
                        <button type="submit" className="px-3 py-1 rounded bg-blue-600 text-white text-xs font-medium">Save Estimate</button>
                      </form>
                    )}
                    <div className="space-y-2">
                      {caseDetail.treatmentPlans.map((tp) => (
                        <div key={tp.plan_id} className="text-xs p-2.5 rounded bg-slate-50 border border-slate-200">
                          <div className="flex justify-between font-medium text-slate-800">
                            <span>{tp.planned_sessions} session(s) · {formatEuro(tp.estimated_cost)}</span>
                            <div className="flex items-center gap-1">
                              {tp.budget_overrun_flagged && <span className="text-rose-600 font-bold">OVER BUDGET</span>}
                              <StatusBadge status={tp.approval_status} />
                            </div>
                          </div>
                          <div className="text-slate-600 mt-1">{tp.summary}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold text-sm text-slate-900">
                        Actual Costs ({formatEuro(activeCase.actual_cost)}) · Var:{' '}
                        <span className={Number(activeCase.cost_variance) > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                          {Number(activeCase.cost_variance) >= 0 ? '+' : ''}
                          {formatEuro(activeCase.cost_variance)}
                        </span>
                      </h4>
                      {canEditActiveCase && !['SUBMITTED_FOR_AUDIT', 'AUDITED', 'CLOSED'].includes(activeCase.status) && (
                        <button
                          type="button"
                          onClick={() => setShowNewActual(!showNewActual)}
                          className="text-xs text-blue-600 font-medium hover:underline"
                        >
                          + Record Actual
                        </button>
                      )}
                    </div>
                    {showNewActual && canEditActiveCase && (
                      <form onSubmit={handleCreateActualCost} className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                        <input required placeholder="Delivered service description" value={actualForm.description}
                          onChange={(e) => setActualForm({ ...actualForm, description: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs" />
                        <input type="number" min="0" step="0.01" required placeholder="Actual cost (€)" value={actualForm.actualAmount}
                          onChange={(e) => setActualForm({ ...actualForm, actualAmount: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs" />
                        <input placeholder="Variance reason (required if different from estimate)" value={actualForm.varianceReason}
                          onChange={(e) => setActualForm({ ...actualForm, varianceReason: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1 text-xs" />
                        <button type="submit" className="px-3 py-1 rounded bg-blue-600 text-white text-xs font-medium">Save Actual Cost</button>
                      </form>
                    )}
                    <div className="space-y-2">
                      {caseDetail.actualCosts.map((ac) => (
                        <div key={ac.actual_cost_id} className="text-xs p-2.5 rounded bg-slate-50 border border-slate-200">
                          <div className="flex justify-between font-medium text-slate-800">
                            <span>{ac.description}</span>
                            <span>{formatEuro(ac.actual_amount)}</span>
                          </div>
                          {ac.variance_reason && (
                            <div className="text-slate-500 mt-1 italic">Variance note: {ac.variance_reason}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Specialty Clinical Records & Attachments (Own-Specialty Specialists Only) */}
                {activeCase.clinical_access === 'FULL_OWN_SPECIALTY' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold text-sm text-slate-900">
                        {activeCase.specialty_name} Clinical Documentation ({caseDetail.clinicalRecords.length})
                      </h4>
                      {canEditActiveCase && (
                        <button
                          type="button"
                          onClick={() => setShowNewRecord(!showNewRecord)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
                        >
                          {showNewRecord ? 'Close Form' : `+ Document ${activeCase.specialty_name} Visit`}
                        </button>
                      )}
                    </div>

                    {showNewRecord && canEditActiveCase && (
                      <form onSubmit={handleCreateRecord} className="rounded-xl border border-blue-200 bg-blue-50/30 p-4 space-y-4">
                        {activeCase.specialty_code === 'DENTISTRY' && (
                          <>
                            <DentalChart
                              selectedTeeth={recordForm.affectedTeethFdi}
                              onToggleTooth={(tooth) => {
                                const exists = recordForm.affectedTeethFdi.includes(tooth);
                                setRecordForm({
                                  ...recordForm,
                                  affectedTeethFdi: exists
                                    ? recordForm.affectedTeethFdi.filter((t) => t !== tooth)
                                    : [...recordForm.affectedTeethFdi, tooth],
                                });
                              }}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">Treatment Type *</label>
                                <input required value={recordForm.dentalTreatmentType}
                                  onChange={(e) => setRecordForm({ ...recordForm, dentalTreatmentType: e.target.value })}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">Radiograph Findings</label>
                                <input value={recordForm.radiographFindings}
                                  onChange={(e) => setRecordForm({ ...recordForm, radiographFindings: e.target.value })}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-xs font-medium text-slate-700 mb-1">Periodontal Notes</label>
                                <input value={recordForm.periodontalNotes}
                                  onChange={(e) => setRecordForm({ ...recordForm, periodontalNotes: e.target.value })}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              </div>
                            </div>
                          </>
                        )}

                        {activeCase.specialty_code === 'PODIATRY' && (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">Affected Area *</label>
                                <select value={recordForm.affectedArea}
                                  onChange={(e) => setRecordForm({ ...recordForm, affectedArea: e.target.value })}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white">
                                  <option value="RIGHT_FOOT">Right Foot</option>
                                  <option value="LEFT_FOOT">Left Foot</option>
                                  <option value="BILATERAL">Bilateral</option>
                                  <option value="ANKLE">Ankle</option>
                                  <option value="OTHER">Other</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">Treatment Type *</label>
                                <input required value={recordForm.podiatryTreatmentType}
                                  onChange={(e) => setRecordForm({ ...recordForm, podiatryTreatmentType: e.target.value })}
                                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              </div>
                            </div>
                            <PodiatryDiagram
                              affectedArea={recordForm.affectedArea}
                              annotations={recordForm.footDiagramAnnotations}
                              onToggleZone={(zoneId, label) => {
                                const next = { ...recordForm.footDiagramAnnotations };
                                if (next[zoneId]) delete next[zoneId];
                                else next[zoneId] = { note: `Tenderness / treatment at ${label}` };
                                setRecordForm({ ...recordForm, footDiagramAnnotations: next });
                              }}
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <input placeholder="Gait assessment" value={recordForm.gaitAssessment}
                                onChange={(e) => setRecordForm({ ...recordForm, gaitAssessment: e.target.value })}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              <input placeholder="Pressure distribution" value={recordForm.pressureDistribution}
                                onChange={(e) => setRecordForm({ ...recordForm, pressureDistribution: e.target.value })}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              <input placeholder="Mobility assessment" value={recordForm.mobilityAssessment}
                                onChange={(e) => setRecordForm({ ...recordForm, mobilityAssessment: e.target.value })}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                              <input placeholder="Skin / Nail assessment" value={recordForm.skinAssessment}
                                onChange={(e) => setRecordForm({ ...recordForm, skinAssessment: e.target.value })}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                            </div>
                          </>
                        )}

                        {activeCase.specialty_code !== 'DENTISTRY' && activeCase.specialty_code !== 'PODIATRY' && (
                          <DynamicSpecialtyForm
                            schema={activeCase.clinical_template_schema}
                            value={recordForm.specialtyData}
                            onChange={(val) => setRecordForm({ ...recordForm, specialtyData: val })}
                          />
                        )}

                        <div className="space-y-2">
                          <textarea required rows="2" placeholder="Clinical observations *"
                            value={recordForm.clinicalObservations}
                            onChange={(e) => setRecordForm({ ...recordForm, clinicalObservations: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                          <textarea rows="2" placeholder="Doctor's notes"
                            value={recordForm.doctorNotes}
                            onChange={(e) => setRecordForm({ ...recordForm, doctorNotes: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white" />
                        </div>
                        <button type="submit" className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                          Save Clinical Record
                        </button>
                      </form>
                    )}

                    {/* Existing Clinical Records */}
                    <div className="space-y-3">
                      {caseDetail.clinicalRecords.map((rec) => (
                        <div key={rec.record_id} className="rounded-lg border border-slate-200 p-4 space-y-3 bg-white">
                          <div className="flex items-center justify-between text-xs text-slate-500">
                            <span className="font-semibold text-slate-700">Visit Date: {formatDate(rec.visit_date)}</span>
                            <span>Record #{rec.record_id}</span>
                          </div>
                          {activeCase.specialty_code === 'DENTISTRY' && (
                            <DentalChart selectedTeeth={rec.affected_teeth_fdi || []} readOnly />
                          )}
                          {activeCase.specialty_code === 'PODIATRY' && (
                            <PodiatryDiagram
                              affectedArea={rec.affected_area || 'RIGHT_FOOT'}
                              annotations={rec.foot_diagram_annotations || {}}
                              readOnly
                            />
                          )}
                          {activeCase.specialty_code !== 'DENTISTRY' && activeCase.specialty_code !== 'PODIATRY' && (
                            <DynamicSpecialtyForm
                              schema={activeCase.clinical_template_schema}
                              value={rec.specialty_data || {}}
                              readOnly
                            />
                          )}
                          <div className="text-sm text-slate-800 space-y-1">
                            <div><span className="font-semibold">Observations:</span> {rec.clinical_observations}</div>
                            {rec.doctor_notes && <div><span className="font-semibold">Doctor Notes:</span> {rec.doctor_notes}</div>}
                            {rec.radiograph_findings && <div><span className="font-semibold">Radiograph:</span> {rec.radiograph_findings}</div>}
                            {rec.gait_assessment && <div><span className="font-semibold">Gait:</span> {rec.gait_assessment}</div>}
                            {rec.pressure_distribution && <div><span className="font-semibold">Plantar Pressure:</span> {rec.pressure_distribution}</div>}
                            {rec.mobility_assessment && <div><span className="font-semibold">Mobility:</span> {rec.mobility_assessment}</div>}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Attachments */}
                    <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                      <h4 className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                        <Paperclip className="w-4 h-4 text-slate-600" /> Case Attachments ({caseDetail.attachments.length})
                      </h4>
                      {canEditActiveCase && (
                        <form onSubmit={handleUploadAttachment} className="flex flex-wrap gap-2 items-center bg-slate-50 p-3 rounded-lg border border-slate-200">
                          <input type="file" required onChange={(e) => setUploadFile(e.target.files?.[0] || null)} className="text-xs" />
                          <select value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value)}
                            className="rounded border border-slate-300 px-2 py-1 text-xs bg-white">
                            <option value="XRAY">X-Ray</option>
                            <option value="PHOTOGRAPH">Photograph</option>
                            <option value="ASSESSMENT_IMAGE">Assessment Image</option>
                            <option value="REPORT">Report (PDF)</option>
                          </select>
                          <input placeholder="Description" value={uploadDesc} onChange={(e) => setUploadDesc(e.target.value)}
                            className="flex-1 min-w-[140px] rounded border border-slate-300 px-2 py-1 text-xs bg-white" />
                          <button type="submit" className="inline-flex items-center gap-1 px-3 py-1 rounded bg-slate-900 text-white text-xs font-medium">
                            <Upload className="w-3 h-3" /> Upload
                          </button>
                        </form>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {caseDetail.attachments.map((att) => (
                          <div key={att.attachment_id} className="border border-slate-200 rounded-lg p-3 space-y-2 bg-slate-50">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800 truncate">{att.file_name}</span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px]">{att.category}</span>
                            </div>
                            {att.mime_type.startsWith('image/') && (
                              <img
                                src={`/api/cases/attachments/${att.attachment_id}/download?token=${tokenParam}`}
                                alt={att.file_name}
                                className="w-full h-36 object-contain rounded bg-white border border-slate-200"
                              />
                            )}
                            <div className="text-[11px] text-slate-500">
                              {att.description || 'No description'} · Uploaded by {att.uploaded_by_name}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Patient Appointments */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <h2 className="font-semibold text-slate-900 mb-3">Appointment History ({appointments.length})</h2>
        <div className="divide-y divide-slate-100 text-sm">
          {appointments.map((a) => (
            <div key={a.appointment_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono font-semibold text-slate-800 mr-2">{a.appointment_code}</span>
                <span>{formatDateTime(a.scheduled_start)}</span>
                <span className="text-slate-500 text-xs ml-2">
                  {a.specialty_name} · {a.specialist_name} · {a.appointment_type}
                </span>
              </div>
              <StatusBadge status={a.status} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
