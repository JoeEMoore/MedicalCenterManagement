# User Guide — Medical Center Management System

Short guide for the course demo. Open http://localhost:3000 after `npm run setup && npm start`.

All demo passwords: **`DemoPass123!`**

---

## 1. Sign in

Use the quick-role buttons or type a username (`receptionist`, `dr.brown`, `dr.wilson`, `finance`, `sysadmin`).

---

## 2. Concurrent edit lock (demo)

**Policy:** Read-only viewing **is allowed** while another user holds the edit lock.

1. As **dr.brown**, open **Patients → PAT-0001 John Smith**.
2. Click **Acquire edit lock**. Banner turns green.
3. As **dr.wilson** (second browser or after sign-out), open the same patient. You should see an **in use / read-only** banner with Brown’s name and expiry, plus next steps: **wait** or **Request access**.
4. Wilson may click **Request access** (logged for the holder). Viewing still works; edits require the lock.
5. As Brown, click **Release lock**. Wilson can then acquire it.
6. If a lock is not released, it expires after the configurable lease (**15 minutes** default in `system_settings.lock_lease_minutes`).

Writes require `X-Lock-Token` plus matching patient `version` (optimistic concurrency).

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
| Invoiced | €300 |
| Paid | €250 |
| Outstanding | €50 |
| PAY-001 / PAY-002 | €108 / €72 at 60% |

Use **Reports** for case/period finance. Payment rules: `%` or fixed fee via `PATCH /api/finance/specialties/:code/payment-rule`.

---

## 5. Mock reminders

**Appointments → Dispatch mock reminders** marks all `SCHEDULED` reminders as `SENT` with a mock provider note (no real email/SMS).
