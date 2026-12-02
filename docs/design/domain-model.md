# Domain Model — Medical Center Management System

**Project:** Medical Center Management System (Fall 2026 Educational Project)  
**Related Documents:** `requirements-analysis.md`, `use-cases.md`, `erd-and-schema.md`

---

## 1. Architectural Overview & Bounded Contexts

The domain model is structured into five cohesive subdomains that preserve a shared patient identity while isolating specialty-specific clinical records, scheduling, concurrency control, and financial accounting:

1. **Identity & Access Control:** `User`, `Role`, `Specialist`, `Specialty`, `SystemSetting`
2. **Patient & Concurrency Control:** `Patient`, `RecordLock`, `RecordLockRequest`
3. **Clinical Care & Specialty Extensibility:** `ClinicalCase`, `ClinicalRecord`, `DentalClinicalDetails`, `PodiatryClinicalDetails`, `TreatmentPlan`, `TreatmentPlanItem`, `Attachment`
4. **Scheduling & Notifications:** `Appointment`, `AppointmentReminder`, `Room`
5. **Financial Accounting, Auditing & Remuneration:** `Budget`, `CaseActualCost`, `Invoice`, `FinancialTransaction`, `CaseAudit`, `PaymentRule`, `SpecialistPayment`, `AuditLog`

---

## 2. UML Domain Class Diagrams

### 2.1 Core Clinical, Scheduling & Concurrency Domain Model

```mermaid
classDiagram
    class Role {
        +string roleCode
        +string displayName
        +string description
    }

    class User {
        +bigint userId
        +string username
        +string email
        +string fullName
        +string passwordHash
        +boolean isActive
        +authenticate() bool
        +hasPermission(action) bool
    }

    class Specialty {
        +bigint specialtyId
        +string code
        +string name
        +string departmentName
        +string caseCodePrefix
        +jsonb clinicalTemplateSchema
        +boolean isActive
        +validateClinicalPayload(payload) bool
    }

    class Specialist {
        +bigint specialistId
        +string licenseNumber
        +string professionalTitle
        +boolean isActive
    }

    class Patient {
        +bigint patientId
        +string patientCode
        +string firstName
        +string lastName
        +date dateOfBirth
        +string phone
        +string email
        +string address
        +string emergencyContactName
        +string emergencyContactPhone
        +string generalMedicalNotes
        +date registrationDate
        +int version
        +getFinancialSummary() FinancialSummary
    }

    class RecordLock {
        +bigint lockId
        +uuid lockToken
        +timestamptz lockedAt
        +timestamptz expiresAt
        +timestamptz releasedAt
        +string status
        +string overrideReason
        +isExpired(now) bool
        +renewLease(minutes) void
        +release() void
    }

    class RecordLockRequest {
        +bigint requestId
        +timestamptz requestedAt
        +string status
        +string note
    }

    class Room {
        +bigint roomId
        +string roomCode
        +string name
        +boolean isActive
    }

    class Appointment {
        +bigint appointmentId
        +string appointmentCode
        +timestamptz scheduledStart
        +int durationMinutes
        +timestamptz scheduledEnd
        +string appointmentType
        +string status
        +reschedule(newStart, duration) void
        +cancel(reason) void
    }

    class AppointmentReminder {
        +bigint reminderId
        +string channel
        +int leadTimeMinutes
        +timestamptz scheduledSendAt
        +string deliveryStatus
        +timestamptz sentAt
        +dispatchMock() void
    }

    class ClinicalCase {
        +bigint caseId
        +string caseCode
        +string primaryDiagnosis
        +string status
        +date openedDate
        +date completedDate
        +int version
        +submitForAudit() void
        +markAudited() void
    }

    class ClinicalRecord {
        +bigint recordId
        +date visitDate
        +string clinicalObservations
        +string doctorNotes
        +jsonb specialtyData
        +int version
    }

    class DentalClinicalDetails {
        +bigint recordId
        +string[] affectedTeethFdi
        +string treatmentType
        +jsonb odontogramAnnotations
        +string radiographFindings
        +string periodontalNotes
    }

    class PodiatryClinicalDetails {
        +bigint recordId
        +string affectedArea
        +string treatmentType
        +string gaitAssessment
        +string pressureDistribution
        +string mobilityAssessment
        +string skinAssessment
        +string nailAssessment
        +jsonb footDiagramAnnotations
    }

    class TreatmentPlan {
        +bigint planId
        +string summary
        +int plannedSessions
        +numeric estimatedCost
        +string approvalStatus
        +boolean budgetOverrunFlagged
        +int version
        +approve(userId) void
    }

    class TreatmentPlanItem {
        +bigint itemId
        +string procedureName
        +int sessionCount
        +numeric unitEstimatedCost
        +numeric lineEstimatedCost
    }

    class Attachment {
        +bigint attachmentId
        +string category
        +string fileName
        +string storageKey
        +string mimeType
        +bigint fileSizeBytes
        +string sha256Checksum
        +string description
        +timestamptz uploadedAt
    }

    %% Identity & Specialist Relationships
    Role "1" -- "0..*" User : assigns
    User "1" -- "0..1" Specialist : profile of
    Specialty "1" -- "0..*" Specialist : practices in

    %% Patient & Locking Relationships
    Patient "1" -- "0..*" RecordLock : locked by
    User "1" -- "0..*" RecordLock : holds
    RecordLock "1" -- "0..*" RecordLockRequest : waiting queue
    User "1" -- "0..*" RecordLockRequest : requests

    %% Scheduling Relationships
    Patient "1" -- "0..*" Appointment : books
    Specialist "1" -- "0..*" Appointment : conducts
    Specialty "1" -- "0..*" Appointment : department
    Room "0..1" -- "0..*" Appointment : hosted in
    ClinicalCase "0..1" -- "0..*" Appointment : linked to
    Appointment "1" *-- "0..*" AppointmentReminder : triggers

    %% Clinical Case & Specialty Extensibility Relationships
    Patient "1" -- "0..*" ClinicalCase : has
    Specialty "1" -- "0..*" ClinicalCase : categorized under
    Specialist "1" -- "0..*" ClinicalCase : responsible for
    ClinicalCase "1" *-- "0..*" ClinicalRecord : documents
    ClinicalRecord "1" -- "0..1" DentalClinicalDetails : dentistry extension
    ClinicalRecord "1" -- "0..1" PodiatryClinicalDetails : podiatry extension
    ClinicalCase "1" *-- "0..*" TreatmentPlan : proposes
    TreatmentPlan "1" *-- "0..*" TreatmentPlanItem : itemizes
    ClinicalCase "1" -- "0..*" Attachment : stores
    ClinicalRecord "0..1" -- "0..*" Attachment : captured during
    User "1" -- "0..*" Attachment : uploads
```

### 2.2 Financial Accounting, Case Auditing & Specialist Payment Sub-Model

```mermaid
classDiagram
    class Patient {
        +bigint patientId
        +string patientCode
    }

    class ClinicalCase {
        +bigint caseId
        +string caseCode
        +string status
    }

    class Specialist {
        +bigint specialistId
    }

    class Specialty {
        +bigint specialtyId
        +string code
    }

    class User {
        +bigint userId
        +string fullName
    }

    class Budget {
        +bigint budgetId
        +string scope
        +numeric allocatedAmount
        +numeric approvedAmount
        +date effectiveFrom
        +date effectiveTo
        +string approvalStatus
        +timestamptz approvedAt
        +int version
        +isWithinLimit(amount) bool
    }

    class CaseActualCost {
        +bigint actualCostId
        +date serviceDate
        +string description
        +numeric actualAmount
        +string varianceReason
        +boolean isEligibleForRemuneration
    }

    class Invoice {
        +bigint invoiceId
        +string invoiceNumber
        +numeric totalAmount
        +string status
        +date issuedDate
        +date dueDate
        +recalculateStatus() void
    }

    class FinancialTransaction {
        +bigint transactionId
        +string transactionType
        +numeric amount
        +timestamptz transactionDate
        +string paymentMethod
        +string status
        +string referenceCode
    }

    class CaseAudit {
        +bigint caseAuditId
        +string auditCode
        +numeric estimatedCostSnapshot
        +numeric actualCostSnapshot
        +numeric varianceAmount
        +string auditStatus
        +timestamptz auditedAt
        +string auditNotes
        +approve(auditorId) void
    }

    class PaymentRule {
        +bigint paymentRuleId
        +string calculationType
        +numeric ratePercentage
        +numeric fixedAmount
        +date effectiveFrom
        +date effectiveTo
        +boolean isActive
        +computePayout(eligibleAmount, procedures) numeric
    }

    class SpecialistPayment {
        +bigint paymentId
        +string paymentCode
        +numeric eligibleAmount
        +string calculationBasis
        +numeric appliedRate
        +numeric calculatedAmount
        +string status
        +timestamptz calculatedAt
        +timestamptz approvedAt
        +string paymentReference
        +approve(userId) void
        +recordExternalSettlement(ref) void
    }

    class AuditLog {
        +bigint auditLogId
        +string entityType
        +string entityId
        +string action
        +timestamptz occurredAt
        +jsonb previousValue
        +jsonb newValue
        +string reason
    }

    class SystemSetting {
        +string settingKey
        +jsonb settingValue
        +timestamptz updatedAt
    }

    %% Financial Relationships
    Patient "1" -- "0..*" Budget : allocates
    ClinicalCase "0..1" -- "0..*" Budget : case envelope
    ClinicalCase "1" *-- "0..*" CaseActualCost : incurs
    Patient "1" -- "0..*" Invoice : billed to
    ClinicalCase "0..1" -- "0..*" Invoice : billed for
    Patient "1" -- "0..*" FinancialTransaction : settles
    ClinicalCase "0..1" -- "0..*" FinancialTransaction : applies to
    Invoice "0..1" -- "0..*" FinancialTransaction : pays against

    %% Audit & Specialist Payment Relationships
    ClinicalCase "1" -- "0..*" CaseAudit : audited by
    User "1" -- "0..*" CaseAudit : performs
    Specialty "0..1" -- "0..*" PaymentRule : default rule
    Specialist "0..1" -- "0..*" PaymentRule : override rule
    Specialist "1" -- "0..*" SpecialistPayment : earns
    ClinicalCase "1" -- "0..*" SpecialistPayment : originates
    CaseAudit "1" -- "0..*" SpecialistPayment : authorizes
    PaymentRule "1" -- "0..*" SpecialistPayment : governs
    User "0..1" -- "0..*" SpecialistPayment : approves

    %% Governance & Audit Trail
    User "0..1" -- "0..*" AuditLog : initiates
    User "0..1" -- "0..*" SystemSetting : updates
```

---

## 3. Traceability to Suggested Entities & Justification for Extensions

### 3.1 Mapping of the 14 Suggested Entities (Brief §7)

| Suggested Entity (Brief §7) | Domain Class / SQL Table | Refinements Applied |
|---|---|---|
| `Patient` | `Patient` (`patients`) | Added immutable `patient_code` (`PAT-0001`), emergency contact fields (Appendix A), `registration_date`, and optimistic concurrency `version`. |
| `User` | `User` (`users`) | Normalized role FK (`role_code` → `roles`), password hash, active flag, timestamps. |
| `Specialist` | `Specialist` (`specialists`) | Linked 1:1 to `User` and N:1 to `Specialty`; extracted configurable `payment_rule` into effective-dated `PaymentRule` table. |
| `Specialty` | `Specialty` (`specialties`) | Added `department_name`, `case_code_prefix` (`DEN`, `POD`), and `clinical_template_schema` (JSONB schema for dynamic specialty forms). |
| `Case` | `ClinicalCase` (`clinical_cases`) | Renamed in SQL from reserved keyword `CASE`; added `case_code`, explicit audit lifecycle statuses, and `version`. |
| `TreatmentPlan` | `TreatmentPlan` (`treatment_plans`) | Added `budget_overrun_flagged`, `version`, approval metadata, and decomposed procedures into `TreatmentPlanItem`. |
| `ClinicalRecord` | `ClinicalRecord` (`clinical_records`) | Implemented hybrid extensibility: common clinical fields + `specialty_data` JSONB + typed 1:1 extension subtypes for Dentistry and Podiatry. |
| `Attachment` | `Attachment` (`attachments`) | Linked to both `ClinicalCase` and optional `ClinicalRecord`; added `category`, `mime_type`, `file_size_bytes`, and `sha256_checksum` for integrity/security. |
| `Appointment` | `Appointment` (`appointments`) | Added `appointment_code`, optional `case_id` and `room_id`, computed `scheduled_end`, and DB-enforced non-overlap constraints; extracted reminders into `AppointmentReminder`. |
| `Budget` | `Budget` (`budgets`) | Supports both `PATIENT`-level (e.g., €500 overall) and `CASE`-level (e.g., €200 dental, €140 podiatry) envelopes with explicit `scope` and check constraint. |
| `FinancialTransaction` | `FinancialTransaction` (`financial_transactions`) | Narrowed cleanly to monetary settlement ledger (`PAYMENT`, `REFUND`, `ADJUSTMENT`) alongside dedicated `CaseActualCost` and `Invoice` entities. |
| `SpecialistPayment` | `SpecialistPayment` (`specialist_payments`) | Linked directly to approving `CaseAudit` and `PaymentRule`; snapshots `eligible_amount`, `calculation_basis`, and `applied_rate` for historical immutability. |
| `AuditLog` | `AuditLog` (`audit_logs`) | Enforced append-only immutability via DB trigger; stores JSONB `previous_value` and `new_value` plus optional `reason` and request metadata. |
| `RecordLock` | `RecordLock` (`record_locks`) | Added unguessable `lock_token` (UUID), lease `expires_at`, lifecycle status (`ACTIVE`, `RELEASED`, `EXPIRED`, `OVERRIDDEN`), override metadata, and partial unique index on active patient locks. |

### 3.2 Justification for Extended Entities & Key Design Trade-Offs

| Extension / Pattern | Justification |
|---|---|
| **`Role`** | Normalizes the 6 roles from Brief §3 into a reference table instead of free-text strings, guaranteeing referential integrity and clean RBAC seeding while allowing System Administrators to manage role metadata. |
| **`DentalClinicalDetails` & `PodiatryClinicalDetails` + `ClinicalRecord.specialtyData` (Hybrid Strategy)** | Pure EAV/JSONB sacrifices type safety and SQL queryability for core specialties, while pure table-per-specialty forces schema migrations whenever a new specialty is added. The hybrid model gives Dentistry (FDI tooth array, odontogram annotations, radiograph findings) and Podiatry (affected foot, gait, pressure, mobility, skin, nail, foot diagram annotations) strongly typed relational columns and constraints, while `Specialty.clinical_template_schema` + `ClinicalRecord.specialty_data` JSONB lets `OTHER_SPECIALIST` departments be added purely through configuration (satisfying NFR Maintainability). |
| **`TreatmentPlanItem`** | Brief §4.2 and Appendices C/D list multi-step procedures and session counts (e.g., "Examination/X-ray; restoration; follow-up"). Decomposing items allows structured per-procedure costing (also needed when a specialist's `PaymentRule` is `FIXED_FEE_PER_PROCEDURE`). |
| **`Room` & `AppointmentReminder`** | Brief §4.3 explicitly calls for room conflict prevention where implemented and configurable reminders with delivery status tracking. A 1:N `AppointmentReminder` entity supports multiple reminders per visit (e.g., 24h email + 2h SMS), retries, and mock provider logs without bloating `Appointment`. |
| **`CaseActualCost` & `Invoice` (Separated from `Budget` & `FinancialTransaction`)** | Appendix E explicitly instructs: *"Students should model budget, invoicing, and payment as distinct concepts."* Separating **TreatmentPlan** (estimate), **CaseActualCost** (delivered cost + variance reason), **Budget** (approved spending limit), **Invoice** (patient billing demand), and **FinancialTransaction** (patient payments/refunds) eliminates accounting ambiguity and reproduces every Appendix E calculation (`remaining_budget = approved_budget - actual_costs`, `outstanding_balance = invoiced - paid`) accurately. |
| **`CaseAudit`** | Appendix F includes an explicit Case Audit worksheet (`AUD-001`, comparing estimated vs. actual cost, variance `-€20`, case status, payment status, auditor, audit date). Modeling `CaseAudit` as a first-class entity enforces a database-backed approval gate (`BR-10`): no `SpecialistPayment` can exist without referencing an `APPROVED` `CaseAudit`. |
| **`PaymentRule`** | Storing a single scalar rate column on `Specialist` would retroactively alter historical payout logic whenever a specialist's commission rate changes. Effective-dated `PaymentRule` rows (supporting specialist-specific overrides and specialty-level defaults, plus both percentage and fixed-fee rules) solve temporal accuracy cleanly. |
| **`RecordLockRequest`** | Brief §4.6 and Appendix G specify informing waiting users (e.g., Dr. Wilson) and supporting "waiting or requesting access". A separate `RecordLockRequest` table handles multiple waiting users cleanly instead of a single `waiting_user_id` column that would overwrite prior requesters. |
| **`SystemSetting`** | Centralizes configurable operational parameters required by the brief (default `record_lock_lease_minutes = 15`, budget warning thresholds, default reminder lead time) without hardcoding magic numbers in application code. |
| **Intentional Non-Extension: `Department` as attribute on `Specialty`** | Brief §7 does not separate `Department` from `Specialty`, and Appendices B and E treat "Dentistry" and "Podiatry" identically as both department and specialty. Keeping `department_name` on `Specialty` avoids unnecessary join depth for this scope while preserving an easy path to promote `departments` to a parent table if sub-specialties (e.g., Orthodontics under Dentistry) are introduced later. |

---

## 4. Key Entity State Lifecycles

- **`ClinicalCase.status`:** `OPEN` → `IN_PROGRESS` → `COMPLETED` → `SUBMITTED_FOR_AUDIT` → (`AUDITED` | back to `IN_PROGRESS` if audit returns `REVISION_REQUIRED`) → `CLOSED` (or `CANCELLED` prior to completion).
- **`Appointment.status`:** `PENDING` ↔ `CONFIRMED` → (`COMPLETED` | `CANCELLED` | `MISSED`). Only `PENDING` and `CONFIRMED` occupy specialist/room schedule exclusion slots.
- **`RecordLock.status`:** `ACTIVE` → (`RELEASED` | `EXPIRED` | `OVERRIDDEN`). At most one `ACTIVE` lock per `patient_id` at any instant.
- **`CaseAudit.audit_status`:** `PENDING` → (`APPROVED` | `REVISION_REQUIRED` | `REJECTED`).
- **`SpecialistPayment.status`:** `CALCULATED` → `APPROVED` → `RECORDED_PAID` (or `CANCELLED` prior to settlement).
