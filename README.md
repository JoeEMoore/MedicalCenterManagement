# Medical Center Management System (MCMS)

A full-stack **Node.js + PostgreSQL + React** application for managing a multi-specialty medical center, featuring specialty-isolated clinical documentation (Dentistry, Podiatry, and extensible JSON-schema specialties), DB-enforced single-writer patient record locking, conflict-free appointment scheduling, patient/case budgeting with overrun warnings, audit-gated specialist compensation, and an append-only audit log.

---

## Key Features & Locked Architectural Decisions

- **6-Role RBAC (`ADMIN_RECEPTIONIST`, `DENTIST`, `PODIATRIST`, `OTHER_SPECIALIST`, `FINANCE_ACCOUNTANT`, `SYSTEM_ADMIN`)**:
  - Cross-specialty clinical isolation: specialists only read/write clinical records and attachments for their own specialty; other roles see case metadata and financials without clinical notes.
  - All `403` denials are recorded in `audit_logs` as `ACCESS_DENIED`.
  - User deactivation or role change increments `users.token_version`, invalidating active JWTs immediately.
- **DB-Enforced Single-Writer Patient Edit Lock (15-Minute Lease)**:
  - Partial unique index `idx_record_locks_one_active_per_patient` enforces at most one `ACTIVE` lock per patient at the database layer.
  - Read-only `GET` access remains available while another user holds the lock, displaying an explicit **"In Use (Read-Only Allowed)"** banner with lock holder name, expiry timestamp, and a **Request Access** waiting queue (`record_lock_requests`).
  - Write operations require both an active `X-Lock-Token` and matching optimistic `version` (`423 Locked` on missing/stale lock, `409 Conflict` on stale version).
  - `SYSTEM_ADMIN` can force-override an active lock with a mandatory audited reason.
- **Specialty-Specific Clinical Forms & Attachments**:
  - **Dentistry (`DENTISTRY`)**: Interactive FDI odontogram (teeth 11–48), treatment type, radiograph findings, and periodontal notes (`dental_clinical_details`).
  - **Podiatry (`PODIATRY`)**: Affected area selector, interactive clickable foot zone diagram, gait, plantar pressure distribution, mobility, skin, and nail assessments (`podiatry_clinical_details`).
  - **Other Specialties (e.g., `DERMATOLOGY`)**: Dynamic JSON Schema forms validated server-side with Ajv (`specialty_data`).
  - **Attachments**: Multipart upload with MIME/extension allowlist, 10 MB limit, SHA-256 checksum, and specialty-authorized download.
- **Conflict-Free Appointment Scheduling & Mock Reminders**:
  - PostgreSQL `EXCLUDE USING gist` constraints prevent overlapping active appointments for the same specialist or the same room at the database layer (`409 Conflict`).
  - Mock reminder scheduler and dispatcher (`EMAIL` / `SMS`) with delivery status and simulated failure testing.
- **Financial Lifecycle, Over-Budget Gate & Audit-Gated Specialist Payouts**:
  - Strict separation between **Budgets** (`budgets`), **Estimated Treatment Plans** (`treatment_plans`), **Actual Delivered Costs** (`case_actual_costs` with mandatory variance reasons), **Invoices** (`invoices`), and **Payments/Refunds** (`financial_transactions`).
  - Over-budget estimates or actuals trigger warnings and require Finance/System Admin explicit `overrideBudget` approval.
  - **Specialist Payments (`PAY-XXX`)** are gated by a PostgreSQL trigger + service check requiring a `COMPLETED`/`AUDITED` case and an `APPROVED` `CaseAudit` (`AUD-XXX`), calculated from effective-dated `payment_rules` (`PERCENTAGE_OF_ACTUAL_COST`, `FIXED_FEE_PER_CASE`, `FIXED_FEE_PER_PROCEDURE`).
- **Immutable Append-Only Audit Log**:
  - PostgreSQL trigger `fn_prevent_audit_log_mutation()` blocks `UPDATE` and `DELETE` on `audit_logs`.

---

## Quick Start (One-Command Setup)

### Prerequisites
- **Node.js 20+** and **npm**
- **Docker** (with Docker Compose) **OR** local **PostgreSQL 16+** (`postgresql` + `postgresql-contrib`)

### 1. One-Command Setup
```bash
npm run setup
```
This script:
1. Copies `.env.example` to `.env` if absent.
2. Installs backend and frontend dependencies and builds `client/dist`.
3. Starts PostgreSQL via `docker compose up -d` (if Docker is running) or verifies/starts local PostgreSQL (`mcms` and `mcms_test` databases owned by `mcms_user`).
4. Runs `npm run db:migrate` and `npm run db:seed` (John Smith scenario).

### 2. Start the Application
```bash
npm start
```
Open [http://localhost:3000](http://localhost:3000).

For development with watch mode + Vite dev server:
```bash
npm run dev
# and in a second terminal:
npm --prefix client run dev
```

---

## Seeded Demo Accounts (John Smith Scenario)

All seeded accounts share the demo password: **`DemoPass123!`**

| Username | Role | Specialty | Notes |
|---|---|---|---|
| `receptionist` | Administrator / Receptionist | — | Patient registration, scheduling, mock reminders |
| `dr.brown` | Dentist | Dentistry | Owns case `DEN-001` (est €200, act €180, 60% payout €108) |
| `dr.wilson` | Podiatrist | Podiatry | Owns case `POD-001` (est €140, act €120, 60% payout €72) |
| `dr.garcia` | Other Specialist | Dermatology | Dynamic JSON Schema specialty form |
| `finance` | Finance / Accountant | — | Budgets, invoices, payments, audits, specialist payouts |
| `sysadmin` | System Administrator | — | Users, specialties, settings, lock overrides, audit logs |

### Seeded John Smith (`PAT-0001`) Numbers (Appendix E / F)
- **Approved Patient Budget**: `€500.00`
- **Total Estimated Cost**: `€340.00` (`DEN-001` €200.00 + `POD-001` €140.00)
- **Total Actual Cost**: `€300.00` (`DEN-001` €180.00 + `POD-001` €120.00)
- **Remaining Budget**: `€200.00`
- **Total Invoiced**: `€300.00` (`INV-2026-0001` €180 PAID; `INV-2026-0002` €120 PARTIALLY_PAID €70)
- **Total Paid**: `€250.00` | **Outstanding Balance**: `€50.00`
- **Specialist Payments**: `PAY-001` Dr. Brown `€108.00` (`60%` of €180, `APPROVED`), `PAY-002` Dr. Wilson `€72.00` (`60%` of €120, `APPROVED`)

---

## Automated Tests

Tests run against the dedicated `mcms_test` database (`NODE_ENV=test`), resetting and reseeding cleanly before each suite:

```bash
npm test
```

See [`docs/TEST_EVIDENCE.md`](docs/TEST_EVIDENCE.md) for full test coverage and recorded results.

---

## Project Structure & Design Docs

- `db/migrations/001_init_schema.sql` — PostgreSQL 16+ schema, triggers, GiST exclusion constraints, views, reference seed
- `src/` — Express REST API, JWT + RBAC middleware, lock/budget services, routes, seed/reset scripts
- `client/` — React + Tailwind CSS single-page application
- `tests/` — Automated integration tests (`financial.test.js`, `rbac.test.js`, `locks-and-scheduling.test.js`)
- `docs/USER_GUIDE.md` — Role-by-role user guide and lock/financial walkthrough
- `docs/TEST_EVIDENCE.md` — Test coverage and recorded run output
- `docs/design/` — Locked design specifications (`requirements-analysis.md`, `use-cases.md`, `domain-model.md`, `erd-and-schema.md`)
