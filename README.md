# Medical Center Management System (MCMS)

A **simplified university database-course project**: Node.js (Express) + PostgreSQL, with a thin functional web UI.

Readable SQL is the point of the repo:

- [`db/schema.sql`](db/schema.sql) — tables matching the simplified ER (patients, specialties/cases, clinical JSON, appointments, budgets, financial transactions, specialist payments, record locks, audit log)
- [`db/seed.sql`](db/seed.sql) — John Smith dual-case scenario (Dentistry + Podiatry) with Appendix E/F figures

---

## What this project covers

| Area | Approach |
|---|---|
| Patients & cases | Unique `PAT-XXXX` / `DEN-001`+`POD-001`; two specialties only in the sample |
| Specialty clinical fields | `clinical_records.specialty_data` JSON (no subtype tables / template engines) |
| Appointments | CRUD + mock reminder columns + one-click mock dispatch |
| Finance | Budgets, treatment-plan estimates, `ACTUAL` / `PAYMENT` / `REFUND` transactions, outstanding = actual − paid |
| Specialist pay | `specialties.specialist_rate_percent` (default **60%**) × case actuals |
| Locks | One `ACTIVE` lock per patient (partial unique index), 15-minute lease, read-only while locked |
| RBAC | Six roles on `users.role`; clinical isolation dentist ↔ podiatrist |
| Audit / triggers | Append-only `audit_logs`; immutable `patient_code`; case↔specialist specialty match; auto `completed_date` / `released_at`; no specialist double-booking |

---

## Quick start

**Prerequisites:** Node.js 20+, local PostgreSQL 16+ (`psql`). Docker Compose is optional.

```bash
npm run setup    # installs deps, creates DBs if needed, applies schema + seed
npm start        # http://localhost:3000
```

Or manually:

```bash
cp .env.example .env
# create roles/DBs mcms + mcms_test owned by mcms_user / mcms_password
npm install
npm run db:reset
npm start
```

Useful scripts: `npm run db:reset`, `npm test`.

---

## Demo accounts

Password for all: **`DemoPass123!`**

| Username | Role |
|---|---|
| `receptionist` | Administrator / Receptionist |
| `dr.brown` | Dentist (DEN-001) |
| `dr.wilson` | Podiatrist (POD-001) |
| `finance` | Finance / Accountant |
| `sysadmin` | System Administrator |

### John Smith (`PAT-0001`) numbers

- Budget €500 · Estimated €340 · Actual €300 · Remaining €200  
- Paid €250 · Outstanding €50  
- Specialist payments: `PAY-001` €108, `PAY-002` €72 (60%)

---

## Lock demo

1. Sign in as `dr.brown` → open **John Smith** → **Acquire edit lock (15 min)**.
2. In another browser/session, sign in as `dr.wilson` → same patient → amber **read-only** banner.
3. Brown clicks **Release lock**; Wilson can then acquire.

---

## Tests

```bash
npm test
```

Suites: finance (Appendix E/F + rate calc), RBAC + audit immutability, record locks, DB triggers.  
Evidence: [`docs/TEST_EVIDENCE.md`](docs/TEST_EVIDENCE.md). User guide: [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md).

---

## Layout

```
db/schema.sql   db/seed.sql
src/            Express API (auth, patients, cases, appointments, finance, admin)
public/         Simple HTML/CSS/JS UI (not a SPA framework)
tests/          financial / rbac / locks
docs/           USER_GUIDE, TEST_EVIDENCE (+ optional design notes)
```
