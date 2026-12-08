# User Guide — Medical Center Management System

Short guide for the course demo. Open http://localhost:3000 after `npm run setup && npm start`.

All demo passwords: **`DemoPass123!`**

---

## 1. Sign in

Use the quick-role buttons or type a username (`receptionist`, `dr.brown`, `dr.wilson`, `finance`, `sysadmin`).

---

## 2. Concurrent edit lock (demo)

1. As **dr.brown**, open **Patients → PAT-0001 John Smith**.
2. Click **Acquire edit lock (15 min)**. Banner turns green.
3. As **dr.wilson** (second browser or after sign-out), open the same patient. You should see a **locked / read-only** banner with Brown’s name and expiry. Viewing still works; edits require the lock.
4. As Brown, click **Release lock**. Wilson can then acquire it.
5. If a lock is not released, it expires after **15 minutes** and another user can take over.

Writes to the patient record require the `X-Lock-Token` from the holder’s acquire response (the UI sends this automatically).

---

## 3. Role cheat-sheet

### Receptionist
- Search/register patients, schedule appointments, **Dispatch mock reminders**.
- Cannot open specialist clinical JSON or specialist-payment screens.

### Dentist / Podiatrist
- Own-specialty cases and `specialty_data` (teeth / foot fields in JSON).
- Cross-specialty clinical data is hidden or denied.
- Acquire lock before editing patient-linked clinical content.

### Finance
- Patient financial summary (budget, estimate, actual, paid, outstanding).
- Post payments/refunds; calculate specialist payouts at the specialty’s configured %.
- Cannot acquire locks or create appointments.

### System admin
- User activate/deactivate, audit log, specialty payout rate.

---

## 4. Finance walkthrough (John Smith)

On **Finance**, confirm Appendix E figures for `PAT-0001`:

| Metric | Value |
|---|---|
| Approved budget | €500 |
| Estimated (DEN+POD) | €340 |
| Actual | €300 |
| Remaining budget | €200 |
| Paid | €250 |
| Outstanding | €50 |
| PAY-001 / PAY-002 | €108 / €72 at 60% |

Change the rate with `PATCH /api/finance/specialties/DENTISTRY/rate` `{ "ratePercent": 60 }` (finance/sysadmin) before calculating new case payouts.

---

## 5. Mock reminders

**Appointments → Dispatch mock reminders** marks all `SCHEDULED` reminders as `SENT` with a mock provider note (no real email/SMS).
