# Requirements Analysis — Medical Center Management System

**Project:** Medical Center Management System (Fall 2026 Educational Project)  
**Source Brief:** `Medical_Center_Management_System_Project_Description_Fall26.docx` (November 2026)  
**Related Documents:** `use-cases.md`, `domain-model.md`, `erd-and-schema.md`, `project-context.md`

---

## 1. Purpose, Scope, and Assumptions

The Medical Center Management System supports daily administrative, clinical, and financial operations for a multi-specialty medical center (initially **Dentistry** and **Podiatry**, with extensibility for additional specialties). It maintains a single shared patient record while keeping specialty-specific clinical records, treatment plans, attachments, costs, and case histories logically separated per specialty and responsible specialist.

### Scope Boundaries and Fixed Design Assumptions

- **Educational Scope & Synthetic Data Only:** All clinical templates, diagrams, and seed records (such as the John Smith / Dr. Michael Brown / Dr. Sarah Wilson scenario) are illustrative. Real patient data must never be stored in the system.
- **Read-Only Access While Locked (Locked Design Decision):** When one user holds an active edit lock on a patient record, other authorized users **are permitted read-only access** to view the patient summary, appointments, cases (within their role permissions), and financial overview. All edit controls are disabled, a prominent lock banner identifies the lock holder and expiry time, and any write attempt without a valid lock token is rejected server-side.
- **Mock / Sandbox Reminders:** Appointment reminders (email/SMS) are delivered through a mock notification service or sandbox provider, while still recording full scheduling, channel, lead-time, and delivery status metadata.
- **No External Money Transfer:** Specialist remuneration is calculated, audited, approved, recorded, and reported inside the application. Actual bank transfers, payroll disbursements, and payment gateway integrations are out of scope.
- **Currency & Identifiers:** Illustrative monetary amounts use Euro (`EUR`, `€`) with fixed two-decimal precision (`NUMERIC(12,2)`). Human-readable business codes follow the brief's conventions (`PAT-0001`, `APT-1001`, `DEN-001`, `POD-001`, `AUD-001`).

---

## 2. Users, Roles, and Access Control (RBAC)

### 2.1 Role Definitions

| Role Code | Role Name | Primary Responsibilities | Data Access Boundary |
|---|---|---|---|
| `ADMIN_RECEPTIONIST` | Administrator / Receptionist | Register/update patients; schedule, reschedule, and cancel appointments; configure reminders; maintain department/specialist directory; monitor patient budgets and dashboard indicators; generate administrative reports. | Full administrative & scheduling access; consolidated patient financial summary; non-clinical case metadata (case code, specialty, status, specialist). **No edit access** to clinical diagnoses or specialty clinical forms. |
| `DENTIST` | Dentist | Manage assigned Dentistry cases; acquire patient edit locks; record dental examinations, FDI tooth charting, diagnoses, treatment plans, estimated/actual costs, progress notes, and dental attachments (X-rays, photos). | Full read/write on own/assigned Dentistry cases (when holding patient lock); read-only on shared patient demographics/medical notes and high-level summary of the patient's other specialty cases. |
| `PODIATRIST` | Podiatrist | Manage assigned Podiatry cases; acquire patient edit locks; record foot/gait/pressure/mobility/skin/nail assessments, diagnoses, treatment plans, estimated/actual costs, progress notes, and podiatry attachments. | Full read/write on own/assigned Podiatry cases (when holding patient lock); read-only on shared patient demographics/medical notes and high-level summary of the patient's other specialty cases. |
| `OTHER_SPECIALIST` | Other Specialist | Manage cases for any additionally configured specialty (e.g., Dermatology, Physiotherapy) using that specialty's dynamic clinical template. | Full read/write on own/assigned cases within their specialty (when holding patient lock); same cross-specialty read-only summary boundary as Dentist/Podiatrist. |
| `FINANCE_ACCOUNTANT` | Finance / Accountant | Review estimates vs. actual costs; manage patient/case budgets and approvals; issue invoices; record patient payments/refunds; audit completed cases; calculate, approve, and record specialist payments; generate financial reports. | Full access to budgets, costs, invoices, transactions, case audits, and specialist payments; read-only minimal patient/case identifiers. **No access** to write clinical records or view sensitive clinical notes/images unless explicitly scoped. |
| `SYSTEM_ADMIN` | System Administrator | Manage user accounts, role assignments, permissions, specialties, clinical template schemas, specialist payment rules, lock timeout settings, and access policies; inspect full audit logs; perform emergency lock overrides. | Full configuration, security, and audit administration; clinical/financial records remain governed by explicit audit logging on every action. |

### 2.2 Role-Based Permission Matrix

Legend: **C** = Create, **R** = Read, **U** = Update, **D** = Deactivate/Cancel, **R(own)** = Read assigned/own scope, **U(own+lock)** = Update own case while holding active `RecordLock`, **R(meta)** = Metadata/summary only, **—** = Denied.

| Resource / Capability | Admin / Receptionist | Dentist | Podiatrist | Other Specialist | Finance / Accountant | System Admin |
|---|---|---|---|---|---|---|
| Patient Demographics & General Medical Info | C, R, U (with lock) | R, U(medical notes, with lock) | R, U(medical notes, with lock) | R, U(medical notes, with lock) | R(id/name/contact) | R, U |
| Departments, Specialties & Templates | R, U(directory) | R | R | R | R | C, R, U, D |
| Appointments & Reminders | C, R, U, D | R(own), U(status) | R(own), U(status) | R(own), U(status) | R(summary) | R, U |
| Clinical Cases (Own Specialty) | R(meta) | C, R(own), U(own+lock) | C, R(own), U(own+lock) | C, R(own), U(own+lock) | R(financial fields) | R |
| Clinical Cases (Other Specialties) | R(meta) | R(meta) | R(meta) | R(meta) | R(financial fields) | R |
| Specialty Clinical Forms & Attachments | — | C, R, U(own+lock) | C, R, U(own+lock) | C, R, U(own+lock) | — | R(metadata) |
| Treatment Plans & Estimates | R | C, R, U(own+lock) | C, R, U(own+lock) | C, R, U(own+lock) | R, Approve | R |
| Actual Case Costs | R | C, R, U(own, pre-audit) | C, R, U(own, pre-audit) | C, R, U(own, pre-audit) | R, Audit | R |
| Patient & Case Budgets | C, R, U(propose) | R(assigned patient) | R(assigned patient) | R(assigned patient) | C, R, U, Approve | R |
| Invoices & Financial Transactions | R(summary) | — | — | — | C, R, U(post/void) | R |
| Case Financial Audits & Specialist Payments | R(reports) | R(own payments) | R(own payments) | R(own payments) | C, R, U, Approve | R |
| Payment Rules Configuration | R | R(own rule) | R(own rule) | R(own rule) | R, U(propose/manage) | C, R, U, D |
| Record Locks (Acquire / Release) | Acquire/Release own | Acquire/Release own | Acquire/Release own | Acquire/Release own | Read lock status | Force Override |
| Audit Logs & Reports | R(operational reports) | — | — | — | R(financial audits) | R(all logs) |
| User Accounts & System Settings | — | — | — | — | — | C, R, U, D |

---

## 3. Functional Requirements

### FR-1: Patient Management (Brief §4.1, Appendix A)
- **FR-1.1:** Generate a unique, immutable system identifier (`PAT-XXXX`) for every registered patient.
- **FR-1.2:** Record personal details (first name, last name, date of birth), contact information (phone, email, address), emergency contact details, registration date, and general medical information (allergies, relevant medical history, general notes).
- **FR-1.3:** Provide permission-aware search (by patient ID, name, phone, email, specialty, or active case status), view, and update capabilities.
- **FR-1.4:** Display a consolidated Patient Profile showing upcoming/past appointments, active cases, completed cases, lock status, and financial summary (respecting role visibility).
- **FR-1.5:** Allow a single patient to be concurrently supervised by multiple specialists across different departments/specialties via distinct clinical cases.

### FR-2: Specialty and Case Management (Brief §4.2, Appendices C & D)
- **FR-2.1:** Manage medical departments/specialties (minimum seed: Dentistry, Podiatry) and their configurable clinical documentation templates.
- **FR-2.2:** Create a distinct clinical case (`DEN-001`, `POD-001`, etc.) for each episode or course of treatment, linked to exactly one patient, one specialty, and one primary responsible specialist.
- **FR-2.3:** Track diagnosis, clinical observations, treatment plan (proposed procedures, planned sessions, estimated cost, approval status), visit progress, doctor notes, and case lifecycle status (`OPEN`, `IN_PROGRESS`, `COMPLETED`, `SUBMITTED_FOR_AUDIT`, `AUDITED`, `CLOSED`, `CANCELLED`).
- **FR-2.4:** Render and validate specialty-specific clinical fields rather than enforcing a single generic form:
  - **Dentistry:** Affected teeth (FDI notation, e.g., `16, 17`), treatment type (e.g., dental restoration), schematic dental chart / odontogram annotations, radiograph findings, periodontal notes.
  - **Podiatry:** Affected area (e.g., right foot, left foot, bilateral), treatment type (e.g., physical therapy), gait assessment, plantar pressure distribution, mobility, skin and nail assessments, schematic foot diagram annotations.
  - **Other Specialties:** Dynamically rendered and validated against the specialty's JSON clinical template schema.
- **FR-2.5:** Upload, categorize, store, and retrieve case-linked attachments (X-rays, before/after photographs, assessment images, PDF reports) with upload timestamp, description, MIME validation, checksum, and uploader identity.

### FR-3: Appointment Management and Reminders (Brief §4.3, Appendix B)
- **FR-3.1:** Create, view, reschedule, and cancel appointments (`APT-XXXX`), associating each with a patient, specialist, specialty/department, optional case, optional room, date/time, duration, and appointment type.
- **FR-3.2:** Track appointment statuses: `PENDING`, `CONFIRMED`, `COMPLETED`, `CANCELLED`, and `MISSED`.
- **FR-3.3:** Prevent overlapping active appointments (`PENDING` or `CONFIRMED`) for the same specialist — and for the same room when room scheduling is used — enforced at both application and database layers.
- **FR-3.4:** Configure reminder lead times (e.g., 24 hours before) and channels (`EMAIL`, `SMS`, `MOCK`), dispatch reminders via the mock/sandbox provider, and record delivery status (`SCHEDULED`, `SENT`, `FAILED`, `CANCELLED`) and timestamp.

### FR-4: Patient Budget and Financial Management (Brief §4.4, Appendix E)
- **FR-4.1:** Record allocated and approved budgets at the patient level (overall envelope, e.g., €500) and/or case level (e.g., €200 Dentistry, €140 Podiatry), including effective dates and approver details.
- **FR-4.2:** Record estimated costs on treatment plans before delivery and actual costs on delivered services after delivery, maintaining both separately.
- **FR-4.3:** Compute and display estimate-vs-actual variances (e.g., €200 estimated vs. €180 actual = `-€20`) and require an explanation when variance occurs.
- **FR-4.4:** Model **budget**, **invoicing**, and **payment** as distinct concepts: track amounts invoiced, amounts paid (plus refunds/adjustments), remaining budget (`approved_budget - total_actual_costs`), and outstanding balance (`total_invoiced - net_amount_paid`).
- **FR-4.5:** Provide a consolidated patient financial summary across all cases while preserving full case-level breakdowns.
- **FR-4.6:** Trigger visible warnings (and require authorized budget override/approval) whenever a proposed estimate or recorded actual cost exceeds the available case or patient budget or approval limit.

### FR-5: Specialist Payment and Case Auditing (Brief §4.5, Appendix F)
- **FR-5.1:** Maintain configurable, effective-dated payment rules per specialist or specialty default (e.g., percentage of eligible actual case cost such as 60%, fixed fee per case, or fixed fee per procedure).
- **FR-5.2:** Provide a Case Financial Audit workflow (`AUD-XXXX`) where Finance/Accountant reviews a completed case's estimated cost, actual cost, variance, and supporting items, and approves or returns it for revision.
- **FR-5.3:** Calculate specialist remuneration **exclusively** from cases that are both `COMPLETED` and have an `APPROVED` financial audit, binding the calculation to the exact approved eligible amount and active payment rule.
- **FR-5.4:** Track specialist payment status (`CALCULATED`, `APPROVED`, `RECORDED_PAID`, `CANCELLED`), calculation timestamp, approver, and external payment reference.
- **FR-5.5:** Record an immutable audit trail of all changes to estimates, actual costs, budgets, approvals, case audits, and specialist payments.
- **FR-5.6:** Generate case-level, patient-level, and period-based financial and remuneration reports.

### FR-6: Record Access and Concurrent Editing Protection (Brief §4.6, Appendix G)
- **FR-6.1:** Enforce single-editor exclusivity per patient record at the database and application layers (not merely via UI disabling).
- **FR-6.2:** Acquire a lease-based lock (`RecordLock`) when a user enters edit mode on a patient record or any of its cases, recording lock holder, start time, expiry time (default 15 minutes, configurable), and a unique lock token.
- **FR-6.3:** Allow other authorized users to view the locked patient record in **read-only mode**, clearly displaying who holds the lock, when it expires, and permitted next steps (wait for release or submit an access request).
- **FR-6.4:** Release the lock automatically upon explicit save/close or session termination, and recover abandoned sessions via lease expiration (with heartbeat renewal while the editor remains active).
- **FR-6.5:** Prevent lost updates by combining active `lock_token` validation with optimistic version checking (`version` column) on every mutating request.
- **FR-6.6:** Allow `SYSTEM_ADMIN` to force-override a stuck lock with a mandatory reason, immediately invalidating the previous holder's token and logging the override in `AuditLog`.

### FR-7: Administration Dashboard & Reporting (Brief §8, Appendix H)
- **FR-7.1:** Display real-time operational KPIs for authorized administrative/finance users: registered patients count, today's appointments count, active cases count, and total outstanding patient balances.
- **FR-7.2:** Provide today's schedule list, specialist availability lookup, active case overview, budget overrun alerts, pending audit queue, payment summary, and exportable/printable reports.

---

## 4. Core Operational Workflows

### 4.1 End-to-End Patient, Multi-Specialty Care & Financial Lifecycle (Brief §8 & Appendix I)

1. **Patient Registration (`ADMIN_RECEPTIONIST`):** Register John Smith (`PAT-0001`), record personal/emergency/medical details, and optionally record an initial patient budget (e.g., €500).
2. **Appointment Scheduling & Reminders (`ADMIN_RECEPTIONIST`):** Check specialist (and room) availability; schedule Dentistry appointment (`APT-1001`, Dr. Michael Brown) and Podiatry appointment (`APT-1002`, Dr. Sarah Wilson); configure 24-hour reminders. The mock reminder dispatcher sends reminders before each visit and logs delivery status.
3. **Dental Consultation & Locked Editing (`DENTIST`):** Dr. Brown opens `PAT-0001` and requests edit access. The system grants a 15-minute `RecordLock` (10:30–10:45). Dr. Brown creates case `DEN-001`, fills the Dentistry clinical form (teeth `16, 17`, caries diagnosis), uploads X-rays, creates a treatment plan with estimated cost `€200`, and releases the lock.
4. **Concurrent Edit Attempt (`PODIATRIST`):** While Dr. Brown holds the lock, Dr. Wilson opens `PAT-0001`. The system opens the record in **read-only mode**, informs Dr. Wilson that Dr. Brown is editing until 10:45, disables editing controls, and offers to wait or log an access request.
5. **Podiatry Consultation (`PODIATRIST`):** After Dr. Brown releases the lock, Dr. Wilson acquires the edit lock, creates separate case `POD-001`, completes the Podiatry assessment (right foot, plantar fasciitis, gait/pressure/mobility notes), attaches foot images, proposes a 3-session therapy plan estimated at `€140`, and releases the lock.
6. **Budget Review & Approval (`ADMIN_RECEPTIONIST` / `FINANCE_ACCOUNTANT`):** Administration reviews consolidated estimates (`€340`) against the initial patient budget (`€500`) and approves case budgets (`€200` Dentistry, `€140` Podiatry). If any estimate exceeds available budget, the system raises an alert and blocks progression until approved or adjusted.
7. **Service Delivery & Actual Cost Recording (`DENTIST` / `PODIATRIST`):** After treatment sessions, Dr. Brown records actual costs (`€180`, variance `-€20` with reason) and marks `DEN-001` `COMPLETED`; Dr. Wilson records actual costs (`€120`, variance `-€20`) and marks `POD-001` `COMPLETED`.
8. **Invoicing & Patient Payment (`FINANCE_ACCOUNTANT`):** Finance issues invoices totaling `€300` and records patient payment transactions totaling `€250`, leaving remaining budget `€200` (`€500 - €300`) and outstanding balance `€50` (`€300 - €250`).
9. **Case Financial Audit & Specialist Payment (`FINANCE_ACCOUNTANT`):** Finance executes audit `AUD-001` on `DEN-001` (and `AUD-002` on `POD-001`), verifies variances, and marks audits `APPROVED`. Finance triggers specialist payment calculation under the configured 60% rule: Dr. Brown `€108` (`60% × €180`) and Dr. Wilson `€72` (`60% × €120`), total `€180`.
10. **Reporting (`ADMIN_RECEPTIONIST` / `FINANCE_ACCOUNTANT`):** Generate patient financial summaries, appointment schedules, case audits, and period specialist payment reports.

### 4.2 Concurrent Editing & Lock Lifecycle Workflow

1. **Enter View Mode:** Any authorized user opens patient `PAT-0001` → served immediately in read-only mode (even if locked), along with current lock metadata if an active lease exists.
2. **Request Edit Lock:** User clicks "Edit Record" → API starts a database transaction:
   - First marks any expired `ACTIVE` lock (`expires_at <= now()`) on `PAT-0001` as `EXPIRED`.
   - Attempts to insert a new `ACTIVE` row into `record_locks` (protected by a partial unique index on `patient_id WHERE status = 'ACTIVE'`).
   - **If free:** Lock granted with `lock_token` (UUID) and `expires_at = now() + lease_duration`; `LOCK_ACQUIRE` logged to `audit_logs`.
   - **If held by another user:** Returns HTTP `423 Locked` with `{ lockedBy, lockedAt, expiresAt, readOnlyAllowed: true }`. User remains in read-only view and may submit a `record_lock_requests` waiting entry.
3. **Heartbeat Renewal:** While the editor actively works, the client sends periodic lease renewals (e.g., every 5 minutes) carrying `lock_token`, extending `expires_at`.
4. **Guarded Save (No Lost Updates):** Every `PUT/PATCH/POST` that mutates the patient or its clinical cases must supply both the active `lock_token` AND the record's current `version`. The server verifies inside one transaction that the lock is `ACTIVE`, belongs to the authenticated user, has not expired, and that `version` matches; on success, `version` increments by 1. Stale tokens or versions fail with `423 Locked` or `409 Conflict`.
5. **Release / Expiry / Override:**
   - **Normal Release:** User saves and closes edit mode → lock transitions to `RELEASED`, `released_at = now()`, waiting requesters can now acquire the lock.
   - **Abandoned Session:** Client closes tab or loses connectivity → lease expires after configured timeout (e.g., 15 min); next requester automatically reclaims the lock without manual intervention.
   - **Emergency Override:** `SYSTEM_ADMIN` forces release with a mandatory reason → lock transitions to `OVERRIDDEN`, recorded in `audit_logs`.

### 4.3 Budget Check, Audit & Specialist Payment Workflow

1. Specialist creates/updates a `TreatmentPlan` estimate or records a `CaseActualCost`.
2. System calculates `projected_case_total` and `projected_patient_total` against active approved `Budget` rows.
3. If either exceeds the approved budget (or no approved budget exists), the system sets a `budget_exceeded` warning flag, notifies authorized finance/admin users, and logs the event.
4. Once treatment ends, specialist marks case `COMPLETED` and submits it for audit (`SUBMITTED_FOR_AUDIT`). Actual cost fields become frozen against further specialist edits while under audit.
5. Finance creates/reviews a `CaseAudit` comparing estimated vs. actual costs and variance explanations:
   - `APPROVED` → Case moves to `AUDITED` and becomes eligible for specialist payment calculation.
   - `REVISION_REQUIRED` / `REJECTED` → Case returns to specialist with audit notes for correction.
6. Finance runs specialist payment calculation for the audited case: system looks up the specialist's active `PaymentRule` (falling back to the specialty default rule effective on the case completion date), computes `calculated_amount`, and persists a `SpecialistPayment` linked to `case_id`, `case_audit_id`, and `payment_rule_id`.

---

## 5. Business Rules Register

| Rule ID | Category | Rule Statement | Enforcement Mechanism |
|---|---|---|---|
| **BR-01** | Patient Identity | Every patient must have a unique, system-generated immutable identifier (`PAT-XXXX`). | `UNIQUE` constraint + sequence/code generator; `UPDATE` trigger/app policy blocks code changes. |
| **BR-02** | Multi-Case Care | A patient may have zero, one, or many appointments and multiple concurrent or historical clinical cases across different specialties. | 1:N relationships from `patients` to `appointments` and `clinical_cases`. |
| **BR-03** | Case Ownership | Every clinical case belongs to exactly one patient, exactly one specialty, and must have one responsible specialist whose specialty matches the case's specialty. | `NOT NULL` FKs + DB trigger / application check ensuring `specialist.specialty_id = case.specialty_id`. |
| **BR-04** | Specialty Isolation | Each specialty defines its own clinical fields and documentation template; specialists may only create/edit clinical records for specialties they belong to. | `specialties.clinical_template_schema`, dedicated subtype tables (`dental_clinical_details`, `podiatry_clinical_details`), and RBAC authorization checks. |
| **BR-05** | Scheduling Integrity | No specialist may have two overlapping active (`PENDING` or `CONFIRMED`) appointments; when a room is assigned, no room may be double-booked for overlapping active appointments. | PostgreSQL GiST `EXCLUDE` constraints on `(specialist_id, time_range)` and `(room_id, time_range)` for active statuses. |
| **BR-06** | Estimate vs. Actual Separation | Treatment cost estimates (`treatment_plans`) must be stored separately from actual delivered costs (`case_actual_costs`); modifying actual costs must never overwrite the approved estimate. | Separate tables with immutable snapshots in `case_audits`. |
| **BR-07** | Financial Concept Separation | Budgets, invoices, and patient payments must be modeled as distinct concepts: remaining budget is derived from actual costs against approved budget; outstanding balance is derived from net payments against invoiced amounts. | Separate `budgets`, `invoices`, and `financial_transactions` tables plus reconciled summary view. |
| **BR-08** | Budget Overrun Warning | Whenever a proposed treatment estimate or recorded actual cost causes total costs to exceed the active approved case or patient budget, authorized users must be warned and budget approval/adjustment must be recorded before full approval. | Application financial check + warning flag/audit entry; finance approval workflow. |
| **BR-09** | Non-Negative Monetary Integrity | Monetary amounts (budgets, estimates, actual costs, invoice totals, transaction amounts, specialist payments) must be non-negative (with signed variances/adjustments explicitly typed), and percentage payment rates must be in `[0, 100]`. | SQL `CHECK` constraints (`>= 0`, `BETWEEN 0 AND 100`). |
| **BR-10** | Specialist Payment Eligibility | Specialist payment may only be calculated for cases whose status is `COMPLETED`/`AUDITED` and that have an `APPROVED` `CaseAudit`. A case may not have duplicate active (non-cancelled) specialist payments for the same specialist/basis. | Service-layer gate + FK to `case_audits` + partial unique index on `specialist_payments(case_id, specialist_id) WHERE status <> 'CANCELLED'`. |
| **BR-11** | Configurable Payment Rules | Specialist remuneration must use configurable effective-dated rules (percentage of eligible actual cost or fixed fee per case/procedure), snapshotting the applied rule, basis, and rate onto the payment record so later rule changes never alter historical payouts. | `payment_rules` table + immutable snapshot columns on `specialist_payments`. |
| **BR-12** | Single-Editor Record Lock | Only one user may hold an active edit lock on a patient record at any given time; lock exclusivity must be enforced in the database, not only in the UI. | Partial unique index `ON record_locks(patient_id) WHERE status = 'ACTIVE'` + server-side `lock_token` check. |
| **BR-13** | Read-Only During Lock | Authorized users who do not hold the edit lock may still view the patient record in read-only mode and see lock holder/expiry details, but cannot submit mutations. | Read endpoints skip lock acquisition; write endpoints require valid `lock_token` and return `423 Locked` otherwise. |
| **BR-14** | Abandonment & Lost-Update Prevention | Locks must carry a configurable lease timeout (`expires_at`), auto-expire when abandoned, and be paired with optimistic concurrency (`version`) so an expired editor cannot overwrite newer changes. | Lease expiration check + `version` check on updates (`409 Conflict` on mismatch). |
| **BR-15** | Mandatory Auditability | All creations, updates, status transitions, approvals, lock acquisitions/releases/overrides, and denied privileged access attempts on clinical and financial entities must be written to an append-only `AuditLog` with actor, timestamp, before-value, and after-value. | Transactional audit writer + DB trigger blocking `UPDATE`/`DELETE` on `audit_logs`. |
| **BR-16** | Least-Privilege Privacy | Access to clinical, administrative, and financial data must strictly follow the authenticated user's active role and case assignment; deactivated users (`is_active = false`) cannot authenticate or hold locks. | RBAC middleware, row-level scoping by `specialist_id`/role, protected attachment download proxy. |

---

## 6. Non-Functional Requirements & Operational Strategy

| Area | Requirement & Design Strategy |
|---|---|
| **Security** | Password hashing using Argon2id or bcrypt; short-lived signed session tokens/JWTs with server-side revocation; parameterized queries (zero string-interpolated SQL); strict RBAC middleware on every API route; protected attachment downloads streaming files only after case-level authorization checks; MIME-type and file-size validation on uploads. |
| **Privacy** | Role-based projection of responses (e.g., receptionists receive case metadata without clinical notes/attachments; finance receives financial items without diagnostic notes; specialists see cross-specialty case summaries only). Synthetic data only in all environments. |
| **Reliability** | ACID transactions in PostgreSQL for multi-table financial, audit, and lock operations; lease-based `RecordLock` + optimistic `version` columns preventing lost updates; SHA-256 checksums on attachments to verify file integrity. |
| **Usability** | Role-specific navigation and dashboards (Appendix H); specialty-tailored clinical forms (dental chart for Dentistry, foot/gait/pressure form for Podiatry); clear human-readable lock banners indicating lock holder, expiry time, and next action. |
| **Auditability** | Append-only `audit_logs` table storing `actor_user_id`, `entity_type`, `entity_id`, `action`, `occurred_at`, `previous_value` (JSONB), and `new_value` (JSONB). Database trigger prohibits mutation or deletion of historical audit entries. |
| **Data Integrity** | Normalized PostgreSQL schema with primary keys, foreign keys, `NOT NULL`, `UNIQUE`, `CHECK` constraints, partial unique indexes, and GiST exclusion constraints for appointment overlap prevention, backed by input schema validation in the application layer. |
| **Maintainability** | Hybrid specialty extensibility: new specialties (and their clinical form definitions) can be added via data in `specialties.clinical_template_schema` and stored in `clinical_records.specialty_data` without DDL migrations, while core specialties (Dentistry, Podiatry) benefit from typed subtype tables. |
| **Backup & Recovery** | Automated daily logical backups (`pg_dump --format=custom`) paired with PostgreSQL Point-in-Time Recovery (WAL archiving) for RPO ≤ 15 minutes in production-like deployments; synchronized encrypted snapshots of the attachment storage bucket/directory; documented periodic restore drills verifying DB + attachment checksum consistency. |
