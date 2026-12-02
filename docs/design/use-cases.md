# Use Cases — Medical Center Management System

**Project:** Medical Center Management System (Fall 2026 Educational Project)  
**Related Documents:** `requirements-analysis.md`, `domain-model.md`, `erd-and-schema.md`

---

## 1. Actors

| Actor | Type | Role / Interaction Summary |
|---|---|---|
| **Administrator / Receptionist** | Primary (Human) | Registers patients, schedules appointments, configures reminders, monitors budgets, and views operational dashboards and reports. |
| **Specialist** *(Dentist, Podiatrist, Other Specialist)* | Primary (Human, generalized) | Views shared patient profiles, acquires edit locks, manages specialty-specific cases and clinical forms, uploads attachments, creates treatment plans/estimates, and records actual costs and case completion. |
| **Finance / Accountant** | Primary (Human) | Approves budgets, issues invoices, records patient payments, audits completed cases, calculates/approves specialist payments, and generates financial reports. |
| **System Administrator** | Primary (Human) | Manages user accounts, roles, specialties, clinical template schemas, payment rules, lock timeout settings, audit log review, and emergency lock overrides. |
| **Mock Notification Service** | Secondary (External/Mock) | Receives scheduled appointment reminder dispatches (email/SMS sandbox) and returns delivery confirmation or failure status. |

---

## 2. Use-Case Diagrams

### 2.1 System-Wide Use-Case Diagram

```mermaid
flowchart LR
    %% Primary Actors
    REC["Administrator / Receptionist"]
    SPEC["Specialist\n(Dentist / Podiatrist / Other)"]
    FIN["Finance / Accountant"]
    SYS["System Administrator"]

    %% Secondary Actor
    NOTIF["Mock Notification Service"]

    subgraph MCMS ["Medical Center Management System"]
        direction TB

        subgraph PAT_SCHED ["Patient & Scheduling"]
            UC01(["UC-01: Register & Manage Patient"])
            UC02(["UC-02: Schedule & Manage Appointments"])
            UC02A(["UC-02a: Dispatch Appointment Reminders"])
        end

        subgraph CLINICAL ["Clinical Care & Concurrency"]
            UC03(["UC-03: Acquire / Release Record Edit Lock"])
            UC03A(["UC-03a: View Locked Record Read-Only & Request Access"])
            UC04(["UC-04: Manage Specialty Clinical Case & Attachments"])
            UC05(["UC-05: Create Treatment Plan & Cost Estimate"])
            UC06(["UC-06: Record Actual Costs & Complete Case"])
        end

        subgraph FINANCE ["Budgets, Billing & Specialist Payments"]
            UC07(["UC-07: Manage Budgets, Invoices & Patient Payments"])
            UC07A(["UC-07a: Check Budget Threshold & Warn"])
            UC08(["UC-08: Audit Case Costs & Calculate Specialist Payment"])
        end

        subgraph ADMIN_GOV ["Administration, Security & Reporting"]
            UC09(["UC-09: Manage Users, Specialties, Rules & Lock Override"])
            UC10(["UC-10: View Dashboard & Generate Reports"])
            UC_AUD(["UC-SYS: Record Immutable Audit Log"])
        end
    end

    %% Actor Associations
    REC --- UC01
    REC --- UC02
    REC --- UC07
    REC --- UC10

    SPEC --- UC01
    SPEC --- UC04
    SPEC --- UC05
    SPEC --- UC06

    FIN --- UC07
    FIN --- UC08
    FIN --- UC10

    SYS --- UC09
    SYS --- UC10

    UC02A --- NOTIF

    %% Include & Extend Relationships
    UC02 -.->|"&lt;&lt;include&gt;&gt;"| UC02A
    UC04 -.->|"&lt;&lt;include&gt;&gt;"| UC03
    UC05 -.->|"&lt;&lt;include&gt;&gt;"| UC03
    UC05 -.->|"&lt;&lt;include&gt;&gt;"| UC07A
    UC06 -.->|"&lt;&lt;include&gt;&gt;"| UC03
    UC06 -.->|"&lt;&lt;include&gt;&gt;"| UC07A
    UC03A -.->|"&lt;&lt;extend&gt;&gt;\n[record already locked]"| UC03
    UC04 -.->|"&lt;&lt;include&gt;&gt;"| UC_AUD
    UC07 -.->|"&lt;&lt;include&gt;&gt;"| UC_AUD
    UC08 -.->|"&lt;&lt;include&gt;&gt;"| UC_AUD
    UC09 -.->|"&lt;&lt;include&gt;&gt;"| UC_AUD
```

### 2.2 Concurrent Record Locking & Read-Only Access Detail Diagram

```mermaid
flowchart LR
    U1["User A\n(e.g., Dr. Brown - Dentist)"]
    U2["User B\n(e.g., Dr. Wilson - Podiatrist)"]
    SYS["System Administrator"]

    subgraph LOCK_BOUNDARY ["Patient Record Concurrency Control"]
        L1(["View Patient Record\n(Read-Only Allowed)"])
        L2(["Acquire Edit Lock\n(Lease + Token)"])
        L3(["Renew Lock Lease\n(Heartbeat)"])
        L4(["Save Changes with\nLock Token + Version Check"])
        L5(["Release Edit Lock"])
        L6(["Receive Lock Conflict Notice\n& Submit Access Request"])
        L7(["Auto-Expire Abandoned Lease"])
        L8(["Force Override Lock\nwith Audit Reason"])
    end

    U1 --- L1
    U1 --- L2
    U1 --- L4
    U1 --- L5

    U2 --- L1
    U2 --- L6

    SYS --- L8

    L2 -.->|"&lt;&lt;extend&gt;&gt;\n[active session]"| L3
    L4 -.->|"&lt;&lt;include&gt;&gt;"| L2
    L6 -.->|"&lt;&lt;extend&gt;&gt;\n[lock held by User A]"| L2
    L7 -.->|"&lt;&lt;extend&gt;&gt;\n[now() &gt;= expires_at]"| L2
```

---

## 3. Use-Case Summary Catalog

| ID | Use Case Name | Primary Actor(s) | Brief Reference |
|---|---|---|---|
| **UC-01** | Register & Manage Patient Record | Administrator / Receptionist, Specialist | §4.1, Appendix A |
| **UC-02** | Schedule, Reschedule & Cancel Appointment (with Mock Reminders) | Administrator / Receptionist | §4.3, Appendix B |
| **UC-03** | Acquire, Maintain & Release Patient Record Edit Lock | Specialist, Administrator / Receptionist | §4.6, Appendix G |
| **UC-04** | Manage Specialty-Specific Clinical Case & Attachments | Specialist (Dentist, Podiatrist, Other) | §4.2, Appendices C & D |
| **UC-05** | Create Treatment Plan & Estimate Costs | Specialist | §4.2, §4.4, Appendices C–E |
| **UC-06** | Record Actual Costs & Complete Clinical Case | Specialist | §4.2, §4.4, Appendices E & F |
| **UC-07** | Manage Budgets, Invoices & Patient Payments | Finance / Accountant, Administrator / Receptionist | §4.4, Appendix E |
| **UC-08** | Audit Completed Case Costs & Calculate Specialist Payments | Finance / Accountant | §4.5, Appendix F |
| **UC-09** | Configure Users, Specialties, Templates, Rules & Override Locks | System Administrator | §3, §4.5, §4.6 |
| **UC-10** | View Administration Dashboard & Generate Reports | Administrator / Receptionist, Finance / Accountant | §4.5, §8, Appendix H |

---

## 4. Detailed Use-Case Descriptions

### UC-01: Register & Manage Patient Record

- **Primary Actor:** Administrator / Receptionist
- **Secondary Actors:** Specialist (read-only demographics + permitted general medical notes update with lock), Finance / Accountant (read-only identifiers)
- **Trigger:** A new patient arrives or contacts the medical center, or an existing patient's information requires review/updating.
- **Preconditions:** Actor is authenticated and holds an active account with `ADMIN_RECEPTIONIST` (for registration/demographics) or authorized role (for viewing).
- **Postconditions:** A new patient exists with a unique system-generated `PAT-XXXX` code (or an existing patient record is safely updated), and an `AuditLog` entry records the change.
- **Main Success Scenario:**
  1. Receptionist selects "Register New Patient".
  2. Receptionist enters first name, last name, date of birth, phone, email, address, emergency contact, and initial general medical notes (allergies/history).
  3. System validates required fields, date of birth range, and contact formats.
  4. System generates a unique immutable `patient_code` (e.g., `PAT-0001`), persists the `Patient` record with `version = 1`, and writes a `CREATE` entry to `AuditLog`.
  5. System displays the consolidated Patient Profile (appointments, cases, financial summary, lock status).
- **Alternative / Exception Flows:**
  - **A1 (Update Existing Patient):** Receptionist or authorized Specialist searches for an existing patient, acquires the `RecordLock` (UC-03), updates permitted fields, saves with `lock_token` and `version`, and releases the lock.
  - **E1 (Duplicate Warning):** If name + date of birth or email matches an existing patient, the system warns the receptionist to verify before creating a duplicate.
  - **E2 (Validation Error):** Missing mandatory fields or invalid formats halt persistence with field-level error messages.
- **Business Rules:** `BR-01`, `BR-02`, `BR-12`, `BR-15`, `BR-16`.

---

### UC-02: Schedule, Reschedule & Cancel Appointment (with Mock Reminders)

- **Primary Actor:** Administrator / Receptionist
- **Secondary Actors:** Specialist (views own schedule, updates visit status), Mock Notification Service
- **Trigger:** A patient requests a consultation or follow-up with a specialist, or an existing appointment must be moved/cancelled.
- **Preconditions:** Patient and target Specialist exist and are active; Receptionist is authenticated.
- **Postconditions:** Appointment (`APT-XXXX`) is created/updated with no specialist or room time overlap; associated reminder record(s) are scheduled, sent (mock), or cancelled.
- **Main Success Scenario:**
  1. Receptionist selects Patient (`PAT-0001`), Department/Specialty (e.g., Dentistry), Specialist (Dr. Michael Brown), optional linked Case, optional Room, date/time, duration (e.g., 45 minutes), and appointment type (e.g., Initial consultation).
  2. Receptionist configures reminder settings (channel: `EMAIL` / `SMS` / `MOCK`; lead time: e.g., 24 hours before).
  3. System checks specialist availability and (if assigned) room availability against all `PENDING` and `CONFIRMED` appointments.
  4. System persists the `Appointment` (backed by PostgreSQL exclusion constraints), creates the `AppointmentReminder` entry with `scheduled_send_at`, logs to `AuditLog`, and confirms booking.
  5. When `scheduled_send_at` arrives (or via manual/scheduled mock trigger), the reminder worker dispatches the message through the Mock Notification Service and updates `delivery_status` to `SENT` with `sent_at` and mock provider response.
- **Alternative / Exception Flows:**
  - **A1 (Reschedule):** Receptionist selects a new time slot; system re-checks conflicts, updates appointment times, cancels old pending reminders, and schedules new reminders.
  - **A2 (Cancel / Missed):** Status changes to `CANCELLED` or `MISSED`; pending reminders are marked `CANCELLED`, freeing the specialist/room slot immediately.
  - **E1 (Scheduling Conflict):** Overlapping slot for the same specialist or room is rejected by both service check and database GiST exclusion constraint with HTTP `409 Conflict`, presenting available alternatives.
  - **E2 (Reminder Dispatch Failure):** Mock service simulates failure → `delivery_status = FAILED`, error recorded, eligible for retry.
- **Business Rules:** `BR-02`, `BR-05`, `BR-15`.

---

### UC-03: Acquire, Maintain & Release Patient Record Edit Lock

- **Primary Actor:** Specialist (or Administrator / Receptionist editing patient data)
- **Secondary Actors:** Other concurrent users attempting to view/edit the same patient; System Administrator (emergency override)
- **Trigger:** An authorized user clicks "Edit Record" on a patient profile or opens a clinical case for editing.
- **Preconditions:** User is authenticated and authorized to edit the target patient or case.
- **Postconditions:** Either the user holds an exclusive active `RecordLock` (with UUID `lock_token` and lease `expires_at`), or the user remains in read-only mode with clear lock status information.
- **Main Success Scenario:**
  1. User opens patient `PAT-0001` in read-only view mode and clicks "Edit Record".
  2. Inside an atomic database transaction, the system expires any stale `ACTIVE` locks for `PAT-0001` where `expires_at <= now()`.
  3. System inserts a new `ACTIVE` `RecordLock` row (`locked_by_user_id`, `lock_token`, `locked_at = now()`, `expires_at = now() + configurable_lease_timeout`, default 15 minutes).
  4. System returns `lock_token` to the client, enables edit controls, and writes `LOCK_ACQUIRE` to `AuditLog`.
  5. While editing continues, the client periodically sends a heartbeat renewing `expires_at`.
  6. Every mutating request includes `lock_token` and current entity `version`; server validates lock ownership, non-expiry, and version match before committing.
  7. When finished, user clicks "Save & Close" (or "Release Lock"); system marks lock `RELEASED`, records `released_at`, and logs `LOCK_RELEASE`.
- **Alternative / Exception Flows:**
  - **A1 (Record Locked by Another User — Read-Only Allowed):** Dr. Wilson attempts to edit `PAT-0001` while Dr. Brown holds an active lock. The DB unique partial index prevents a second active lock; the system returns HTTP `423 Locked` with message: *"This patient's record is currently being edited by Dr. Michael Brown until 10:45. You have read-only access; please wait until the record becomes available or request access."* Dr. Wilson continues viewing in read-only mode and may submit a `RecordLockRequest` (waiting queue).
  - **A2 (Abandoned Session / Timeout):** Lock holder closes the browser without releasing. After `expires_at` passes, the next user's acquisition request automatically transitions the stale lock to `EXPIRED` and acquires a fresh lock. If the original user later attempts to save with the expired `lock_token`, the server rejects the write (`423 Locked` / `409 Conflict`), preventing any lost update.
  - **A3 (System Admin Force Override):** If a user urgently needs access before lease expiry, `SYSTEM_ADMIN` invokes emergency override with a mandatory reason; lock status becomes `OVERRIDDEN`, `AuditLog` records the override, and the prior holder's token is immediately invalidated.
- **Business Rules:** `BR-12`, `BR-13`, `BR-14`, `BR-15`.

---

### UC-04: Manage Specialty-Specific Clinical Case & Attachments

- **Primary Actor:** Specialist (`DENTIST`, `PODIATRIST`, or `OTHER_SPECIALIST`)
- **Trigger:** Specialist examines a patient and needs to open a new clinical case or document a follow-up visit.
- **Preconditions:** Specialist is authenticated and holds an active `RecordLock` (UC-03) on the patient record.
- **Postconditions:** Clinical case (`DEN-XXX`, `POD-XXX`, etc.), specialty-specific clinical record, and any uploaded attachments are persisted and audited.
- **Main Success Scenario:**
  1. Specialist selects "New Case" (or opens an existing assigned case) on `PAT-0001`.
  2. System verifies the specialist's specialty matches the case specialty (e.g., Dr. Brown → Dentistry → generates `DEN-001`; Dr. Wilson → Podiatry → generates `POD-001`).
  3. System renders the specialty-specific clinical form:
     - **Dentistry:** Visit date, diagnosis, affected teeth (FDI notation e.g. `16, 17`), treatment type, schematic dental chart annotations, radiograph findings, clinical observations, doctor notes.
     - **Podiatry:** Visit date, diagnosis, affected area (`Right foot`), treatment type, gait/pressure/mobility/skin/nail assessments, schematic foot diagram annotations, clinical observations, doctor notes.
     - **Other Specialty:** Dynamic form rendered from `Specialty.clinical_template_schema`.
  4. Specialist enters clinical data and optionally uploads attachments (X-rays, foot photographs, reports) with category and description.
  5. System validates specialty fields (against typed columns and/or JSON Schema), validates file MIME type and size, computes SHA-256 checksum, stores the binary in protected storage, saves `ClinicalCase`, `ClinicalRecord`, subtype/JSONB details, and `Attachment` metadata, and writes to `AuditLog`.
- **Alternative / Exception Flows:**
  - **A1 (Cross-Specialty Read-Only View):** Dr. Wilson views `PAT-0001` and sees that an active Dentistry case `DEN-001` exists (specialty, status, dates) for care coordination, but cannot edit Dr. Brown's dental record.
  - **E1 (Cross-Specialty Write Attempt):** A Podiatrist attempting to create or edit a Dentistry case receives HTTP `403 Forbidden`, logged as `ACCESS_DENIED` in `AuditLog`.
  - **E2 (Invalid File Type/Size):** Executable or oversized attachment is rejected before storage.
- **Business Rules:** `BR-02`, `BR-03`, `BR-04`, `BR-12`, `BR-15`, `BR-16`.

---

### UC-05: Create Treatment Plan & Estimate Costs

- **Primary Actor:** Specialist
- **Secondary Actors:** Administrator / Receptionist, Finance / Accountant (budget review/approval)
- **Trigger:** Specialist proposes a course of procedures and sessions for an active clinical case.
- **Preconditions:** Active `ClinicalCase` assigned to the specialist; specialist holds `RecordLock` (UC-03).
- **Postconditions:** `TreatmentPlan` and itemized `TreatmentPlanItem` rows are saved with `estimated_cost`; budget threshold check runs and flags any overrun.
- **Main Success Scenario:**
  1. Specialist opens the case and selects "Create / Update Treatment Plan".
  2. Specialist enters proposed procedures (e.g., Examination/X-ray, two dental restorations, follow-up), planned number of sessions, and estimated cost (`€200` for `DEN-001` or `€140` for `POD-001`).
  3. System validates non-negative costs and calculates the total `estimated_cost`.
  4. System executes **UC-07a (Check Budget Threshold)**: compares the case estimate against active case budget and cumulative estimates/actuals across all cases against the patient's overall approved budget.
  5. System saves the `TreatmentPlan` (`approval_status = PROPOSED` or `APPROVED` per center rules), updates audit history, and returns budget status.
- **Alternative / Exception Flows:**
  - **A1 (Budget Overrun Warning):** If `estimated_cost` exceeds available case or patient budget, the system displays a prominent warning, marks `budget_overrun_flagged = true`, notifies Finance/Administration, and requires explicit budget adjustment or authorized approval before marking the plan `APPROVED`.
- **Business Rules:** `BR-06`, `BR-08`, `BR-09`, `BR-12`, `BR-15`.

---

### UC-06: Record Actual Costs & Complete Clinical Case

- **Primary Actor:** Specialist
- **Trigger:** Treatment sessions are delivered and the specialist records final service costs and closes the clinical phase.
- **Preconditions:** Clinical case is `OPEN` or `IN_PROGRESS`; specialist holds `RecordLock` (UC-03).
- **Postconditions:** Actual cost items are persisted separately from estimates; variance is computed; case status transitions to `COMPLETED` / `SUBMITTED_FOR_AUDIT`.
- **Main Success Scenario:**
  1. Specialist records actual delivered service cost item(s) (e.g., `€180` for `DEN-001`, `€120` for `POD-001`) without altering the original treatment plan estimate (`€200` / `€140`).
  2. System computes variance (`actual - estimate`, e.g., `-€20`). Because a variance exists, the system prompts for a variance explanation note.
  3. System runs **UC-07a (Check Budget Threshold)** against active budgets and raises a warning if actual costs exceed approved budget.
  4. Specialist marks the case `COMPLETED` and submits it for financial audit (`SUBMITTED_FOR_AUDIT`).
  5. System freezes specialist edits to actual costs on that case, records `AuditLog` entries, and queues the case for Finance review.
- **Alternative / Exception Flows:**
  - **A1 (Audit Returned for Revision):** If Finance marks the `CaseAudit` as `REVISION_REQUIRED`, the case reopens for cost correction by the specialist, after which it is resubmitted.
  - **E1 (Missing Variance Explanation):** If actual cost differs from estimate and no explanation is entered, validation blocks submission until a reason is provided.
- **Business Rules:** `BR-06`, `BR-08`, `BR-09`, `BR-10`, `BR-15`.

---

### UC-07: Manage Budgets, Invoices & Patient Payments

- **Primary Actor:** Finance / Accountant
- **Secondary Actors:** Administrator / Receptionist (proposes budgets, views financial summaries)
- **Trigger:** A patient budget is allocated/approved, delivered services are billed, or a patient makes a payment.
- **Preconditions:** Actor is authenticated with `FINANCE_ACCOUNTANT` (full billing/payments/approval) or `ADMIN_RECEPTIONIST` (budget creation/view).
- **Postconditions:** Budgets, invoices, and payment transactions are persisted as distinct entities; consolidated patient financial summary reflects exact remaining budget and outstanding balance; all financial mutations are audited.
- **Main Success Scenario:**
  1. **Budget Management:** Finance/Admin creates and approves a patient-level budget (e.g., `€500` for `PAT-0001`) and/or case-level approved budgets (`€200` for `DEN-001`, `€140` for `POD-001`) with effective dates and approver identity.
  2. **Invoicing:** Based on delivered actual costs (`€180` + `€120` = `€300`), Finance issues one or more `Invoice` records (`status = ISSUED`) referencing the case(s).
  3. **Payment Recording:** When the patient pays (e.g., `€250`), Finance records a `FinancialTransaction` (`transaction_type = PAYMENT`, `status = POSTED`, payment method, external reference) linked to the invoice/case.
  4. System updates invoice status (`PARTIALLY_PAID` or `PAID`) and recalculates the Patient Financial Summary:
     - Total Estimated Cost = `€340`
     - Total Actual Cost = `€300`
     - Remaining Budget = `€500 - €300 = €200`
     - Total Invoiced = `€300`, Total Paid = `€250`
     - Outstanding Balance = `€300 - €250 = €50`
  5. Every budget approval, invoice issuance, and payment posting is written to `AuditLog`.
- **Alternative / Exception Flows:**
  - **A1 (Refund or Adjustment):** Finance posts a `REFUND` or `ADJUSTMENT` transaction referencing the original transaction/invoice with a mandatory reason; historical posted transactions are never deleted.
  - **E1 (Overpayment / Negative Amount):** Non-positive payment amounts or payments exceeding invoice balance without explicit credit handling are rejected by validation.
- **Business Rules:** `BR-06`, `BR-07`, `BR-08`, `BR-09`, `BR-15`, `BR-16`.

---

### UC-08: Audit Completed Case Costs & Calculate Specialist Payments

- **Primary Actor:** Finance / Accountant
- **Secondary Actors:** Specialist (read-only view of own calculated/approved payments)
- **Trigger:** One or more cases are in `COMPLETED` / `SUBMITTED_FOR_AUDIT` status and ready for financial verification and specialist remuneration calculation.
- **Preconditions:** Actor holds `FINANCE_ACCOUNTANT`; target case is `COMPLETED` or `SUBMITTED_FOR_AUDIT`.
- **Postconditions:** `CaseAudit` (`AUD-XXXX`) is recorded and approved; `SpecialistPayment` is calculated from the approved eligible amount and active `PaymentRule`, with full audit traceability.
- **Main Success Scenario:**
  1. Finance opens the Pending Audit Queue and selects case `DEN-001`.
  2. System displays estimated cost (`€200`), actual cost (`€180`), variance (`-€20`), variance notes, and treatment summary.
  3. Finance verifies the figures and saves `CaseAudit` (`AUD-001`) with `audit_status = APPROVED`, `audited_by`, and `audited_at`; case transitions to `AUDITED`.
  4. Finance triggers "Calculate Specialist Payment" for `DEN-001`.
  5. System verifies eligibility (`case.status = AUDITED` and `case_audit.audit_status = APPROVED`, and no non-cancelled payment already exists for this case and specialist).
  6. System resolves the active `PaymentRule` for Dr. Brown (or Dentistry default effective at completion date — e.g., `60%` of eligible actual cost).
  7. System calculates `€180 × 60% = €108.00`, creates `SpecialistPayment` (`status = CALCULATED`), snapshotting `payment_rule_id`, `eligible_amount`, `calculation_basis`, and `applied_rate`.
  8. Finance approves the payment (`status = APPROVED`, `approved_by`, `approved_at`) and, when settled externally outside the system, records the reference (`status = RECORDED_PAID`, `payment_reference`).
  9. All audit and payment actions are written to `AuditLog`.
- **Alternative / Exception Flows:**
  - **E1 (Ineligible Case):** Attempting to calculate payment on an `OPEN`, `IN_PROGRESS`, `CANCELLED`, or un-audited case is blocked with HTTP `422 Unprocessable Entity`.
  - **E2 (Duplicate Payment Prevention):** Attempting to calculate a second active payment for the same `(case_id, specialist_id)` is blocked by the partial unique index (`409 Conflict`).
  - **A1 (Fixed-Fee Rule):** If the active rule is `FIXED_FEE_PER_CASE` or `FIXED_FEE_PER_PROCEDURE`, the system computes `fixed_amount` (or `fixed_amount × eligible_procedure_count`) instead of a percentage.
- **Business Rules:** `BR-09`, `BR-10`, `BR-11`, `BR-15`, `BR-16`.

---

### UC-09: Configure Users, Specialties, Templates, Rules & Override Locks

- **Primary Actor:** System Administrator
- **Secondary Actors:** Finance / Accountant (may propose/view payment rules)
- **Trigger:** Onboarding a new staff member, adding a new medical specialty, updating payment rules or lock timeouts, or resolving a stuck record lock.
- **Preconditions:** Actor holds `SYSTEM_ADMIN`.
- **Postconditions:** Configuration updates take effect cleanly without breaking historical clinical or financial data; every administrative change is written to `AuditLog`.
- **Main Success Scenario:**
  1. **User & Role Management:** Create/update user accounts, assign role (`ADMIN_RECEPTIONIST`, `DENTIST`, `PODIATRIST`, `OTHER_SPECIALIST`, `FINANCE_ACCOUNTANT`, `SYSTEM_ADMIN`), link specialist profile to a `Specialty`, or deactivate departed staff (`is_active = false`).
  2. **Specialty & Template Extensibility:** Add a new specialty (e.g., Dermatology, prefix `DER`) with a JSON Schema in `clinical_template_schema` so `OTHER_SPECIALIST` users immediately get tailored clinical forms without database schema changes.
  3. **Payment Rule Configuration:** Create new effective-dated `PaymentRule` records (never mutating past applied rates) for a specific specialist or specialty default.
  4. **System Settings & Emergency Lock Override:** Adjust default lock lease timeout (e.g., 15 minutes) or force-release a stuck `RecordLock` with a mandatory reason logged to `AuditLog`.
- **Business Rules:** `BR-04`, `BR-11`, `BR-14`, `BR-15`, `BR-16`.

---

### UC-10: View Administration Dashboard & Generate Reports

- **Primary Actor:** Administrator / Receptionist, Finance / Accountant
- **Secondary Actors:** System Administrator (full audit log report)
- **Trigger:** Staff open the dashboard for daily operations or generate case/period financial reports.
- **Preconditions:** Actor is authenticated and authorized for the requested report scope.
- **Postconditions:** Accurate, role-filtered KPIs and reports are displayed or exported.
- **Main Success Scenario:**
  1. Actor opens the Administration Dashboard (Appendix H) showing live indicators: registered patients count, today's appointments count & schedule list, active cases count, budget overrun alerts, pending audit queue, and total outstanding patient payments.
  2. Actor selects a report type (Patient Financial Summary, Appointment Schedule, Case Variance Audit Report, Period Specialist Payment Report) and date/department/specialist filters.
  3. System queries reconciled database views enforcing role permissions and returns detailed + aggregated totals.
- **Business Rules:** `BR-07`, `BR-15`, `BR-16`.

---

## 5. End-to-End Traceability (Brief §8 — John Smith Scenario)

| Scenario Step (Brief §8) | Use Case(s) Exercised | Key Data Artifacts Created / Updated |
|---|---|---|
| 1. Receptionist registers John Smith | UC-01 | `Patient` (`PAT-0001`), `AuditLog` |
| 2. Schedule dental (Dr. Brown) & podiatry (Dr. Wilson) appointments | UC-02 | `Appointment` (`APT-1001`, `APT-1002`), `AppointmentReminder` |
| 3. System sends configured reminders | UC-02 (UC-02a) | `AppointmentReminder` (`status = SENT`) via Mock Service |
| 4. Dr. Brown locks record, creates dental case, X-rays, plan (€200) | UC-03, UC-04, UC-05 | `RecordLock` (`ACTIVE`), `ClinicalCase` (`DEN-001`), `ClinicalRecord` + `DentalClinicalDetails`, `Attachment`, `TreatmentPlan` |
| 5. Dr. Wilson attempts to edit while locked | UC-03 (UC-03a) | HTTP `423 Locked`, read-only view served, optional `RecordLockRequest` |
| 6. Dr. Brown releases; Dr. Wilson locks & creates podiatry case (€140) | UC-03, UC-04, UC-05 | `RecordLock` (`RELEASED` → new `ACTIVE`), `ClinicalCase` (`POD-001`), `ClinicalRecord` + `PodiatryClinicalDetails`, `TreatmentPlan` |
| 7. Admin/Finance reviews overall budget (€500) & approves case budgets | UC-07 | `Budget` (patient €500; case €200, €140) |
| 8. Specialists record actual costs (€180, €120) & mark cases completed | UC-06 | `CaseActualCost` (€180, €120), `ClinicalCase` (`COMPLETED`) |
| 9. Finance bills, records payment (€250), audits & calculates specialist pay | UC-07, UC-08 | `Invoice` (€300), `FinancialTransaction` (€250), `CaseAudit` (`AUD-001`, `AUD-002`), `SpecialistPayment` (€108, €72) |
| 10. Administration generates operational & financial reports | UC-10 | Dashboard KPIs, Patient Summary, Specialist Payment Report |
