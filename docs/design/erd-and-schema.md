# Entity-Relationship Diagram & Database Schema — Medical Center Management System

**Project:** Medical Center Management System (Fall 2026 Educational Project)  
**Target RDBMS:** PostgreSQL 16+  
**Related Documents:** `requirements-analysis.md`, `use-cases.md`, `domain-model.md`

---

## 1. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    ROLES ||--o{ USERS : assigns
    USERS ||--o| SPECIALISTS : has_profile
    SPECIALTIES ||--o{ SPECIALISTS : groups

    PATIENTS ||--o{ RECORD_LOCKS : locked_by
    USERS ||--o{ RECORD_LOCKS : holds
    RECORD_LOCKS ||--o{ RECORD_LOCK_REQUESTS : receives
    USERS ||--o{ RECORD_LOCK_REQUESTS : submits

    PATIENTS ||--o{ CLINICAL_CASES : owns
    SPECIALTIES ||--o{ CLINICAL_CASES : categorizes
    SPECIALISTS ||--o{ CLINICAL_CASES : supervises

    PATIENTS ||--o{ APPOINTMENTS : books
    SPECIALISTS ||--o{ APPOINTMENTS : conducts
    SPECIALTIES ||--o{ APPOINTMENTS : department
    ROOMS ||--o{ APPOINTMENTS : hosts
    CLINICAL_CASES ||--o{ APPOINTMENTS : linked_to
    APPOINTMENTS ||--o{ APPOINTMENT_REMINDERS : schedules

    CLINICAL_CASES ||--o{ CLINICAL_RECORDS : contains
    CLINICAL_RECORDS ||--o| DENTAL_CLINICAL_DETAILS : dentistry_subtype
    CLINICAL_RECORDS ||--o| PODIATRY_CLINICAL_DETAILS : podiatry_subtype
    CLINICAL_CASES ||--o{ TREATMENT_PLANS : proposes
    TREATMENT_PLANS ||--o{ TREATMENT_PLAN_ITEMS : itemizes
    CLINICAL_CASES ||--o{ ATTACHMENTS : stores
    CLINICAL_RECORDS ||--o{ ATTACHMENTS : captures
    USERS ||--o{ ATTACHMENTS : uploads

    PATIENTS ||--o{ BUDGETS : allocates
    CLINICAL_CASES ||--o{ BUDGETS : scoped_to
    CLINICAL_CASES ||--o{ CASE_ACTUAL_COSTS : incurs
    PATIENTS ||--o{ INVOICES : billed_to
    CLINICAL_CASES ||--o{ INVOICES : billed_for
    PATIENTS ||--o{ FINANCIAL_TRANSACTIONS : pays
    CLINICAL_CASES ||--o{ FINANCIAL_TRANSACTIONS : applies_to
    INVOICES ||--o{ FINANCIAL_TRANSACTIONS : settles

    CLINICAL_CASES ||--o{ CASE_AUDITS : audited_by
    USERS ||--o{ CASE_AUDITS : audits
    SPECIALTIES ||--o{ PAYMENT_RULES : default_rule
    SPECIALISTS ||--o{ PAYMENT_RULES : override_rule
    SPECIALISTS ||--o{ SPECIALIST_PAYMENTS : receives
    CLINICAL_CASES ||--o{ SPECIALIST_PAYMENTS : generates
    CASE_AUDITS ||--o{ SPECIALIST_PAYMENTS : authorizes
    PAYMENT_RULES ||--o{ SPECIALIST_PAYMENTS : governs

    USERS ||--o{ AUDIT_LOGS : triggers
    USERS ||--o{ SYSTEM_SETTINGS : configures

    ROLES {
        varchar role_code PK
        varchar display_name
        text description
    }

    USERS {
        bigint user_id PK
        varchar username UK
        varchar email UK
        varchar full_name
        text password_hash
        varchar role_code FK
        boolean is_active
    }

    SPECIALTIES {
        bigint specialty_id PK
        varchar code UK
        varchar name
        varchar department_name
        varchar case_code_prefix UK
        jsonb clinical_template_schema
        boolean is_active
    }

    SPECIALISTS {
        bigint specialist_id PK
        bigint user_id UK
        bigint specialty_id FK
        varchar license_number UK
        varchar professional_title
        boolean is_active
    }

    PATIENTS {
        bigint patient_id PK
        varchar patient_code UK
        varchar first_name
        varchar last_name
        date date_of_birth
        varchar phone
        varchar email
        text address
        varchar emergency_contact_name
        varchar emergency_contact_phone
        text general_medical_notes
        date registration_date
        int version
    }

    RECORD_LOCKS {
        bigint lock_id PK
        bigint patient_id FK
        bigint locked_by_user_id FK
        uuid lock_token UK
        timestamptz locked_at
        timestamptz expires_at
        timestamptz released_at
        varchar status
        bigint overridden_by_user_id FK
        text override_reason
    }

    RECORD_LOCK_REQUESTS {
        bigint request_id PK
        bigint lock_id FK
        bigint patient_id FK
        bigint requested_by_user_id FK
        timestamptz requested_at
        varchar status
        text note
    }

    ROOMS {
        bigint room_id PK
        varchar room_code UK
        varchar name
        boolean is_active
    }

    APPOINTMENTS {
        bigint appointment_id PK
        varchar appointment_code UK
        bigint patient_id FK
        bigint specialist_id FK
        bigint specialty_id FK
        bigint case_id FK
        bigint room_id FK
        timestamptz scheduled_start
        int duration_minutes
        timestamptz scheduled_end
        varchar appointment_type
        varchar status
    }

    APPOINTMENT_REMINDERS {
        bigint reminder_id PK
        bigint appointment_id FK
        varchar channel
        int lead_time_minutes
        timestamptz scheduled_send_at
        varchar delivery_status
        timestamptz sent_at
        text provider_response
    }

    CLINICAL_CASES {
        bigint case_id PK
        varchar case_code UK
        bigint patient_id FK
        bigint specialty_id FK
        bigint responsible_specialist_id FK
        text primary_diagnosis
        varchar status
        date opened_date
        date completed_date
        int version
    }

    CLINICAL_RECORDS {
        bigint record_id PK
        bigint case_id FK
        bigint author_specialist_id FK
        date visit_date
        text clinical_observations
        text doctor_notes
        jsonb specialty_data
        int version
    }

    DENTAL_CLINICAL_DETAILS {
        bigint record_id PK
        text_array affected_teeth_fdi
        varchar treatment_type
        jsonb odontogram_annotations
        text radiograph_findings
        text periodontal_notes
    }

    PODIATRY_CLINICAL_DETAILS {
        bigint record_id PK
        varchar affected_area
        varchar treatment_type
        text gait_assessment
        text pressure_distribution
        text mobility_assessment
        text skin_assessment
        text nail_assessment
        jsonb foot_diagram_annotations
    }

    TREATMENT_PLANS {
        bigint plan_id PK
        bigint case_id FK
        text summary
        int planned_sessions
        numeric estimated_cost
        varchar approval_status
        boolean budget_overrun_flagged
        bigint approved_by_user_id FK
        timestamptz approved_at
        int version
    }

    TREATMENT_PLAN_ITEMS {
        bigint item_id PK
        bigint plan_id FK
        varchar procedure_name
        int session_count
        numeric unit_estimated_cost
        numeric line_estimated_cost
    }

    ATTACHMENTS {
        bigint attachment_id PK
        bigint patient_id FK
        bigint case_id FK
        bigint clinical_record_id FK
        varchar category
        varchar file_name
        text storage_key UK
        varchar mime_type
        bigint file_size_bytes
        varchar sha256_checksum
        text description
        bigint uploaded_by_user_id FK
        timestamptz uploaded_at
    }

    BUDGETS {
        bigint budget_id PK
        bigint patient_id FK
        bigint case_id FK
        varchar scope
        numeric allocated_amount
        numeric approved_amount
        date effective_from
        date effective_to
        varchar approval_status
        bigint approved_by_user_id FK
        timestamptz approved_at
        int version
    }

    CASE_ACTUAL_COSTS {
        bigint actual_cost_id PK
        bigint case_id FK
        bigint plan_id FK
        date service_date
        text description
        numeric actual_amount
        text variance_reason
        boolean is_eligible_for_remuneration
        bigint recorded_by_user_id FK
    }

    INVOICES {
        bigint invoice_id PK
        varchar invoice_number UK
        bigint patient_id FK
        bigint case_id FK
        numeric total_amount
        varchar status
        date issued_date
        date due_date
        bigint issued_by_user_id FK
    }

    FINANCIAL_TRANSACTIONS {
        bigint transaction_id PK
        bigint patient_id FK
        bigint case_id FK
        bigint invoice_id FK
        varchar transaction_type
        numeric amount
        timestamptz transaction_date
        varchar payment_method
        varchar status
        varchar reference_code
        bigint created_by_user_id FK
    }

    CASE_AUDITS {
        bigint case_audit_id PK
        varchar audit_code UK
        bigint case_id FK
        numeric estimated_cost_snapshot
        numeric actual_cost_snapshot
        numeric variance_amount
        varchar audit_status
        bigint audited_by_user_id FK
        timestamptz audited_at
        text audit_notes
    }

    PAYMENT_RULES {
        bigint payment_rule_id PK
        bigint specialist_id FK
        bigint specialty_id FK
        varchar calculation_type
        numeric rate_percentage
        numeric fixed_amount
        date effective_from
        date effective_to
        boolean is_active
    }

    SPECIALIST_PAYMENTS {
        bigint payment_id PK
        varchar payment_code UK
        bigint specialist_id FK
        bigint case_id FK
        bigint case_audit_id FK
        bigint payment_rule_id FK
        numeric eligible_amount
        varchar calculation_basis
        numeric applied_rate
        numeric calculated_amount
        varchar status
        timestamptz calculated_at
        bigint approved_by_user_id FK
        timestamptz approved_at
        varchar payment_reference
    }

    AUDIT_LOGS {
        bigint audit_log_id PK
        bigint actor_user_id FK
        varchar entity_type
        varchar entity_id
        varchar action
        timestamptz occurred_at
        jsonb previous_value
        jsonb new_value
        text reason
        varchar ip_address
    }

    SYSTEM_SETTINGS {
        varchar setting_key PK
        jsonb setting_value
        text description
        bigint updated_by_user_id FK
        timestamptz updated_at
    }
```

---

## 2. Key Schema Design Strategies

### 2.1 Concurrent Editing Protection (`record_locks`) & Read-Only Viewing Policy

- **Read-Only Allowed While Locked:** `SELECT` queries against `patients`, `clinical_cases`, `clinical_records`, and financial views do **not** require a lock. The API attaches the current `ACTIVE` lock summary (`locked_by_user_id`, `locked_at`, `expires_at`) to read responses so the UI renders a clear read-only banner.
- **Database-Enforced Single-Writer Exclusivity:** A partial unique index enforces that at most one row per `patient_id` can have `status = 'ACTIVE'` at any instant:

```sql
CREATE UNIQUE INDEX idx_record_locks_one_active_per_patient
    ON record_locks (patient_id)
    WHERE status = 'ACTIVE';
```
- **Lease Acquisition & Abandonment Recovery Pattern:** Inside a single transaction when User B requests edit access to `patient_id = $1`:
  1. Expire any abandoned active lease:
     `UPDATE record_locks SET status = 'EXPIRED', released_at = now() WHERE patient_id = $1 AND status = 'ACTIVE' AND expires_at <= now();`
  2. Insert a new `ACTIVE` row (`lock_token = gen_random_uuid()`, `expires_at = now() + interval '15 minutes'`). If another user holds a non-expired lease, the partial unique index rejects the insert cleanly (HTTP `423 Locked`), and User B can optionally insert a `record_lock_requests` row.
- **Zero Lost Updates (Belt-and-Suspenders):** Every mutation on `patients`, `clinical_cases`, `clinical_records`, or `treatment_plans` requires (a) an active non-expired `lock_token` owned by the authenticated user AND (b) `WHERE version = $expected_version` (incrementing `version = version + 1`). If a stale browser tab submits after lease expiry or override, both checks fail safely.

### 2.2 Specialty-Specific Clinical Data Strategy (Hybrid Relational + JSONB)

- **Core Specialties (Dentistry & Podiatry) — Typed 1:1 Subtype Tables:**
  - `dental_clinical_details` (PK/FK `record_id`) stores FDI tooth numbers (`affected_teeth_fdi TEXT[]`, e.g., `ARRAY['16','17']`), `treatment_type`, structured `odontogram_annotations JSONB`, radiograph findings, and periodontal notes.
  - `podiatry_clinical_details` (PK/FK `record_id`) stores `affected_area` (`RIGHT_FOOT`, `LEFT_FOOT`, `BILATERAL`, etc.), `treatment_type`, `gait_assessment`, `pressure_distribution`, `mobility_assessment`, `skin_assessment`, `nail_assessment`, and `foot_diagram_annotations JSONB`.
- **Extensibility for Additional Specialties (`OTHER_SPECIALIST`) — Schema-Driven JSONB:**
  - `specialties.clinical_template_schema` stores a JSON Schema describing custom fields for any specialty (e.g., Dermatology lesion location, Fitzpatrick skin type).
  - `clinical_records.specialty_data` stores validated specialty payloads indexed with a GIN index (`idx_clinical_records_specialty_data_gin`), allowing new departments/specialties to be onboarded via configuration with zero DDL migrations.

### 2.3 Financial Concept Separation & Reconciliation Equations

To satisfy Appendix E (*"model budget, invoicing, and payment as distinct concepts"*) and Appendix F (case audit & specialist remuneration):

| Concept | Table | Semantics | John Smith Example |
|---|---|---|---|
| **Patient / Case Budget** | `budgets` | Approved spending envelope (`PATIENT` or `CASE` scope). Moves no cash. | Patient: `€500`; Cases: `€200` DEN, `€140` POD |
| **Treatment Estimate** | `treatment_plans` (+ `treatment_plan_items`) | Pre-delivery proposed cost. Never overwritten by actuals. | `€200` DEN + `€140` POD = `€340` |
| **Actual Delivered Cost** | `case_actual_costs` | Post-delivery service cost with variance explanation and eligibility flag. | `€180` DEN + `€120` POD = `€300` |
| **Invoice** | `invoices` | Formal billing demand issued to the patient for delivered costs. | `€300` invoiced |
| **Patient Payment / Refund** | `financial_transactions` | Monetary settlement ledger (`PAYMENT`, `REFUND`, `ADJUSTMENT`). | `€250` paid |
| **Case Financial Audit** | `case_audits` | Verification gate (`AUD-001`) comparing estimate vs. actual before payout. | DEN `-€20` `APPROVED`; POD `-€20` `APPROVED` |
| **Specialist Payment** | `specialist_payments` (+ `payment_rules`) | Remuneration calculated strictly from `APPROVED` audited eligible costs. | Dr. Brown `€108` (60%); Dr. Wilson `€72` (60%) |

- **Remaining Patient Budget** = `approved_patient_budget - total_actual_costs` = `€500 - €300 = €200`
- **Outstanding Patient Balance** = `total_invoiced - net_amount_paid` = `€300 - €250 = €50`

### 2.4 Immutable Audit Trail (`audit_logs`)

- Every significant clinical, financial, RBAC, and lock event writes to `audit_logs` inside the same database transaction as the business change.
- A database trigger (`trg_audit_logs_immutable`) blocks all `UPDATE` and `DELETE` statements on `audit_logs`, guaranteeing tamper-evident history.

---

## 3. PostgreSQL Schema DDL (PostgreSQL 16+)

```sql
-- =============================================================================
-- Medical Center Management System — PostgreSQL Schema DDL
-- Compatible with PostgreSQL 16+
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Helper Trigger Functions
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only; % operations are prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 2. Identity, Roles & System Configuration
-- -----------------------------------------------------------------------------

CREATE TABLE roles (
    role_code       VARCHAR(32) PRIMARY KEY,
    display_name    VARCHAR(100) NOT NULL,
    description     TEXT NOT NULL
);

CREATE TABLE users (
    user_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username        VARCHAR(64) NOT NULL UNIQUE,
    email           VARCHAR(255) NOT NULL UNIQUE,
    full_name       VARCHAR(150) NOT NULL,
    password_hash   TEXT NOT NULL,
    role_code       VARCHAR(32) NOT NULL REFERENCES roles(role_code),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE system_settings (
    setting_key         VARCHAR(100) PRIMARY KEY,
    setting_value       JSONB NOT NULL,
    description         TEXT,
    updated_by_user_id  BIGINT REFERENCES users(user_id),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. Specialties, Specialists & Rooms
-- -----------------------------------------------------------------------------

CREATE TABLE specialties (
    specialty_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code                      VARCHAR(32) NOT NULL UNIQUE,
    name                      VARCHAR(100) NOT NULL UNIQUE,
    department_name           VARCHAR(100) NOT NULL,
    case_code_prefix          VARCHAR(10) NOT NULL UNIQUE,
    description               TEXT,
    clinical_template_schema  JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active                 BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_specialties_updated_at
    BEFORE UPDATE ON specialties
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE specialists (
    specialist_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id             BIGINT NOT NULL UNIQUE REFERENCES users(user_id),
    specialty_id        BIGINT NOT NULL REFERENCES specialties(specialty_id),
    license_number      VARCHAR(64) UNIQUE,
    professional_title  VARCHAR(100),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_specialists_specialty ON specialists(specialty_id);

CREATE TRIGGER trg_specialists_updated_at
    BEFORE UPDATE ON specialists
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE rooms (
    room_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_code     VARCHAR(32) NOT NULL UNIQUE,
    name          VARCHAR(100) NOT NULL,
    specialty_id  BIGINT REFERENCES specialties(specialty_id),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. Patients & Lease-Based Record Locking
-- -----------------------------------------------------------------------------

CREATE TABLE patients (
    patient_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_code             VARCHAR(32) NOT NULL UNIQUE,
    first_name               VARCHAR(100) NOT NULL,
    last_name                VARCHAR(100) NOT NULL,
    date_of_birth            DATE NOT NULL CHECK (date_of_birth <= CURRENT_DATE),
    phone                    VARCHAR(40),
    email                    VARCHAR(255),
    address                  TEXT,
    emergency_contact_name   VARCHAR(150),
    emergency_contact_phone  VARCHAR(40),
    general_medical_notes    TEXT,
    registration_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    version                  INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_by_user_id       BIGINT REFERENCES users(user_id),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_patients_name ON patients(last_name, first_name);
CREATE INDEX idx_patients_email ON patients(email);

CREATE TRIGGER trg_patients_updated_at
    BEFORE UPDATE ON patients
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE record_locks (
    lock_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id              BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    locked_by_user_id       BIGINT NOT NULL REFERENCES users(user_id),
    lock_token              UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    locked_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at              TIMESTAMPTZ NOT NULL,
    released_at             TIMESTAMPTZ,
    status                  VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE', 'RELEASED', 'EXPIRED', 'OVERRIDDEN')),
    overridden_by_user_id   BIGINT REFERENCES users(user_id),
    override_reason         TEXT,
    CHECK (expires_at > locked_at),
    CHECK (
        (status = 'OVERRIDDEN' AND overridden_by_user_id IS NOT NULL AND override_reason IS NOT NULL)
        OR status <> 'OVERRIDDEN'
    )
);

-- Database-level guarantee: at most one ACTIVE edit lock per patient at any time
CREATE UNIQUE INDEX idx_record_locks_one_active_per_patient
    ON record_locks(patient_id)
    WHERE status = 'ACTIVE';

CREATE INDEX idx_record_locks_patient_history
    ON record_locks(patient_id, locked_at DESC);

CREATE TABLE record_lock_requests (
    request_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    lock_id               BIGINT NOT NULL REFERENCES record_locks(lock_id) ON DELETE CASCADE,
    patient_id            BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    requested_by_user_id  BIGINT NOT NULL REFERENCES users(user_id),
    requested_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    status                VARCHAR(20) NOT NULL DEFAULT 'WAITING'
                          CHECK (status IN ('WAITING', 'NOTIFIED', 'CANCELLED', 'FULFILLED')),
    note                  TEXT
);

CREATE INDEX idx_record_lock_requests_active
    ON record_lock_requests(patient_id, status)
    WHERE status = 'WAITING';

-- -----------------------------------------------------------------------------
-- 5. Clinical Cases, Specialty Clinical Records, Plans & Attachments
-- -----------------------------------------------------------------------------

CREATE TABLE clinical_cases (
    case_id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_code                  VARCHAR(32) NOT NULL UNIQUE,
    patient_id                 BIGINT NOT NULL REFERENCES patients(patient_id),
    specialty_id               BIGINT NOT NULL REFERENCES specialties(specialty_id),
    responsible_specialist_id  BIGINT NOT NULL REFERENCES specialists(specialist_id),
    primary_diagnosis          TEXT,
    status                     VARCHAR(24) NOT NULL DEFAULT 'OPEN'
                               CHECK (status IN (
                                   'OPEN', 'IN_PROGRESS', 'COMPLETED',
                                   'SUBMITTED_FOR_AUDIT', 'AUDITED', 'CLOSED', 'CANCELLED'
                               )),
    opened_date                DATE NOT NULL DEFAULT CURRENT_DATE,
    completed_date             DATE,
    version                    INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (completed_date IS NULL OR completed_date >= opened_date)
);

CREATE INDEX idx_clinical_cases_patient ON clinical_cases(patient_id);
CREATE INDEX idx_clinical_cases_specialist ON clinical_cases(responsible_specialist_id);
CREATE INDEX idx_clinical_cases_status ON clinical_cases(status);

CREATE TRIGGER trg_clinical_cases_updated_at
    BEFORE UPDATE ON clinical_cases
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Enforce BR-03: responsible specialist must belong to the case's specialty
CREATE OR REPLACE FUNCTION fn_validate_case_specialist_specialty()
RETURNS TRIGGER AS $$
DECLARE
    v_spec_specialty_id BIGINT;
BEGIN
    SELECT specialty_id INTO v_spec_specialty_id
    FROM specialists
    WHERE specialist_id = NEW.responsible_specialist_id;

    IF v_spec_specialty_id IS DISTINCT FROM NEW.specialty_id THEN
        RAISE EXCEPTION 'Responsible specialist (%) does not belong to specialty (%)',
            NEW.responsible_specialist_id, NEW.specialty_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_clinical_cases_match_specialty
    BEFORE INSERT OR UPDATE OF specialty_id, responsible_specialist_id
    ON clinical_cases
    FOR EACH ROW EXECUTE FUNCTION fn_validate_case_specialist_specialty();

CREATE TABLE clinical_records (
    record_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id               BIGINT NOT NULL REFERENCES clinical_cases(case_id) ON DELETE CASCADE,
    author_specialist_id  BIGINT NOT NULL REFERENCES specialists(specialist_id),
    visit_date            DATE NOT NULL DEFAULT CURRENT_DATE,
    clinical_observations TEXT,
    doctor_notes          TEXT,
    specialty_data        JSONB NOT NULL DEFAULT '{}'::jsonb,
    version               INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_clinical_records_case ON clinical_records(case_id, visit_date DESC);
CREATE INDEX idx_clinical_records_specialty_data_gin ON clinical_records USING GIN (specialty_data);

CREATE TRIGGER trg_clinical_records_updated_at
    BEFORE UPDATE ON clinical_records
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Dentistry subtype table (1:1 extension of clinical_records)
CREATE TABLE dental_clinical_details (
    record_id               BIGINT PRIMARY KEY REFERENCES clinical_records(record_id) ON DELETE CASCADE,
    affected_teeth_fdi      TEXT[] NOT NULL DEFAULT '{}',
    treatment_type          VARCHAR(120),
    odontogram_annotations  JSONB NOT NULL DEFAULT '{}'::jsonb,
    radiograph_findings     TEXT,
    periodontal_notes       TEXT
);

-- Podiatry subtype table (1:1 extension of clinical_records)
CREATE TABLE podiatry_clinical_details (
    record_id                 BIGINT PRIMARY KEY REFERENCES clinical_records(record_id) ON DELETE CASCADE,
    affected_area             VARCHAR(64) NOT NULL
                              CHECK (affected_area IN ('LEFT_FOOT', 'RIGHT_FOOT', 'BILATERAL', 'ANKLE', 'OTHER')),
    treatment_type            VARCHAR(120),
    gait_assessment           TEXT,
    pressure_distribution     TEXT,
    mobility_assessment       TEXT,
    skin_assessment           TEXT,
    nail_assessment           TEXT,
    foot_diagram_annotations  JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE treatment_plans (
    plan_id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id                 BIGINT NOT NULL REFERENCES clinical_cases(case_id) ON DELETE CASCADE,
    summary                 TEXT NOT NULL,
    planned_sessions        INTEGER NOT NULL DEFAULT 1 CHECK (planned_sessions >= 1),
    estimated_cost          NUMERIC(12, 2) NOT NULL CHECK (estimated_cost >= 0),
    approval_status         VARCHAR(24) NOT NULL DEFAULT 'PROPOSED'
                            CHECK (approval_status IN ('DRAFT', 'PROPOSED', 'APPROVED', 'REJECTED', 'SUPERSEDED')),
    budget_overrun_flagged  BOOLEAN NOT NULL DEFAULT FALSE,
    approved_by_user_id     BIGINT REFERENCES users(user_id),
    approved_at             TIMESTAMPTZ,
    version                 INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_by_user_id      BIGINT NOT NULL REFERENCES users(user_id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_treatment_plans_case ON treatment_plans(case_id);

CREATE TRIGGER trg_treatment_plans_updated_at
    BEFORE UPDATE ON treatment_plans
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE treatment_plan_items (
    item_id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    plan_id              BIGINT NOT NULL REFERENCES treatment_plans(plan_id) ON DELETE CASCADE,
    procedure_name       VARCHAR(200) NOT NULL,
    session_count        INTEGER NOT NULL DEFAULT 1 CHECK (session_count >= 1),
    unit_estimated_cost  NUMERIC(12, 2) NOT NULL CHECK (unit_estimated_cost >= 0),
    line_estimated_cost  NUMERIC(12, 2) GENERATED ALWAYS AS (session_count * unit_estimated_cost) STORED
);

CREATE INDEX idx_treatment_plan_items_plan ON treatment_plan_items(plan_id);

CREATE TABLE attachments (
    attachment_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id             BIGINT NOT NULL REFERENCES clinical_cases(case_id) ON DELETE CASCADE,
    clinical_record_id  BIGINT REFERENCES clinical_records(record_id) ON DELETE SET NULL,
    category            VARCHAR(32) NOT NULL DEFAULT 'OTHER'
                        CHECK (category IN ('XRAY', 'PHOTOGRAPH', 'ASSESSMENT_IMAGE', 'REPORT', 'CONSENT', 'OTHER')),
    file_name           VARCHAR(255) NOT NULL,
    storage_key         TEXT NOT NULL UNIQUE,
    mime_type           VARCHAR(128) NOT NULL,
    file_size_bytes     BIGINT NOT NULL CHECK (file_size_bytes > 0),
    sha256_checksum     CHAR(64) NOT NULL,
    description         TEXT,
    uploaded_by_user_id BIGINT NOT NULL REFERENCES users(user_id),
    uploaded_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_attachments_case ON attachments(case_id);
CREATE INDEX idx_attachments_patient ON attachments(patient_id);

-- -----------------------------------------------------------------------------
-- 6. Appointments & Mock Reminders
-- -----------------------------------------------------------------------------

CREATE TABLE appointments (
    appointment_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appointment_code    VARCHAR(32) NOT NULL UNIQUE,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    specialist_id       BIGINT NOT NULL REFERENCES specialists(specialist_id),
    specialty_id        BIGINT NOT NULL REFERENCES specialties(specialty_id),
    case_id             BIGINT REFERENCES clinical_cases(case_id) ON DELETE SET NULL,
    room_id             BIGINT REFERENCES rooms(room_id) ON DELETE SET NULL,
    scheduled_start     TIMESTAMPTZ NOT NULL,
    duration_minutes    INTEGER NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 480),
    scheduled_end       TIMESTAMPTZ NOT NULL,
    appointment_type    VARCHAR(100) NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'MISSED')),
    notes               TEXT,
    created_by_user_id  BIGINT NOT NULL REFERENCES users(user_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (scheduled_end > scheduled_start),

    -- Enforce BR-05: no overlapping active appointments for the same specialist
    CONSTRAINT excl_appointments_specialist_overlap
        EXCLUDE USING gist (
            specialist_id WITH =,
            tstzrange(scheduled_start, scheduled_end, '[)') WITH &&
        )
        WHERE (status IN ('PENDING', 'CONFIRMED')),

    -- Enforce BR-05: no overlapping active appointments for the same room (when assigned)
    CONSTRAINT excl_appointments_room_overlap
        EXCLUDE USING gist (
            room_id WITH =,
            tstzrange(scheduled_start, scheduled_end, '[)') WITH &&
        )
        WHERE (room_id IS NOT NULL AND status IN ('PENDING', 'CONFIRMED'))
);

CREATE INDEX idx_appointments_patient ON appointments(patient_id, scheduled_start DESC);
CREATE INDEX idx_appointments_specialist_time ON appointments(specialist_id, scheduled_start);

CREATE OR REPLACE FUNCTION fn_compute_appointment_end()
RETURNS TRIGGER AS $$
BEGIN
    NEW.scheduled_end := NEW.scheduled_start + make_interval(mins => NEW.duration_minutes);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_appointments_compute_end
    BEFORE INSERT OR UPDATE OF scheduled_start, duration_minutes
    ON appointments
    FOR EACH ROW EXECUTE FUNCTION fn_compute_appointment_end();

CREATE TRIGGER trg_appointments_updated_at
    BEFORE UPDATE ON appointments
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE appointment_reminders (
    reminder_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appointment_id     BIGINT NOT NULL REFERENCES appointments(appointment_id) ON DELETE CASCADE,
    channel            VARCHAR(20) NOT NULL CHECK (channel IN ('EMAIL', 'SMS', 'MOCK')),
    lead_time_minutes  INTEGER NOT NULL CHECK (lead_time_minutes >= 0),
    scheduled_send_at  TIMESTAMPTZ NOT NULL,
    delivery_status    VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
                       CHECK (delivery_status IN ('SCHEDULED', 'SENT', 'FAILED', 'CANCELLED')),
    sent_at            TIMESTAMPTZ,
    provider_response  TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_appointment_reminders_due
    ON appointment_reminders(scheduled_send_at)
    WHERE delivery_status = 'SCHEDULED';

-- -----------------------------------------------------------------------------
-- 7. Budgets, Actual Costs, Invoices & Financial Transactions
-- -----------------------------------------------------------------------------

CREATE TABLE budgets (
    budget_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id           BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id              BIGINT REFERENCES clinical_cases(case_id) ON DELETE CASCADE,
    scope                VARCHAR(16) NOT NULL CHECK (scope IN ('PATIENT', 'CASE')),
    allocated_amount     NUMERIC(12, 2) NOT NULL CHECK (allocated_amount >= 0),
    approved_amount      NUMERIC(12, 2) NOT NULL CHECK (approved_amount >= 0),
    effective_from       DATE NOT NULL DEFAULT CURRENT_DATE,
    effective_to         DATE,
    approval_status      VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                         CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
    approved_by_user_id  BIGINT REFERENCES users(user_id),
    approved_at          TIMESTAMPTZ,
    notes                TEXT,
    version              INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_by_user_id   BIGINT NOT NULL REFERENCES users(user_id),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    CHECK (
        (scope = 'PATIENT' AND case_id IS NULL)
        OR (scope = 'CASE' AND case_id IS NOT NULL)
    )
);

CREATE INDEX idx_budgets_patient ON budgets(patient_id, scope);
CREATE INDEX idx_budgets_case ON budgets(case_id) WHERE case_id IS NOT NULL;

CREATE TRIGGER trg_budgets_updated_at
    BEFORE UPDATE ON budgets
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE case_actual_costs (
    actual_cost_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id                       BIGINT NOT NULL REFERENCES clinical_cases(case_id) ON DELETE CASCADE,
    plan_id                       BIGINT REFERENCES treatment_plans(plan_id) ON DELETE SET NULL,
    service_date                  DATE NOT NULL DEFAULT CURRENT_DATE,
    description                   TEXT NOT NULL,
    actual_amount                 NUMERIC(12, 2) NOT NULL CHECK (actual_amount >= 0),
    variance_reason               TEXT,
    is_eligible_for_remuneration  BOOLEAN NOT NULL DEFAULT TRUE,
    recorded_by_user_id           BIGINT NOT NULL REFERENCES users(user_id),
    created_at                    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_case_actual_costs_case ON case_actual_costs(case_id);

CREATE TRIGGER trg_case_actual_costs_updated_at
    BEFORE UPDATE ON case_actual_costs
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE invoices (
    invoice_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_number      VARCHAR(40) NOT NULL UNIQUE,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id             BIGINT REFERENCES clinical_cases(case_id) ON DELETE SET NULL,
    total_amount        NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    status              VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
                        CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID')),
    issued_date         DATE NOT NULL DEFAULT CURRENT_DATE,
    due_date            DATE,
    notes               TEXT,
    issued_by_user_id   BIGINT NOT NULL REFERENCES users(user_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (due_date IS NULL OR due_date >= issued_date)
);

CREATE INDEX idx_invoices_patient ON invoices(patient_id, status);
CREATE INDEX idx_invoices_case ON invoices(case_id) WHERE case_id IS NOT NULL;

CREATE TRIGGER trg_invoices_updated_at
    BEFORE UPDATE ON invoices
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TABLE financial_transactions (
    transaction_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id             BIGINT REFERENCES clinical_cases(case_id) ON DELETE SET NULL,
    invoice_id          BIGINT REFERENCES invoices(invoice_id) ON DELETE SET NULL,
    transaction_type    VARCHAR(20) NOT NULL
                        CHECK (transaction_type IN ('PAYMENT', 'REFUND', 'ADJUSTMENT')),
    amount              NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    transaction_date    TIMESTAMPTZ NOT NULL DEFAULT now(),
    payment_method      VARCHAR(32)
                        CHECK (payment_method IN ('CASH', 'CARD', 'BANK_TRANSFER', 'INSURANCE', 'OTHER')),
    status              VARCHAR(20) NOT NULL DEFAULT 'POSTED'
                        CHECK (status IN ('PENDING', 'POSTED', 'REVERSED', 'VOID')),
    reference_code      VARCHAR(100),
    notes               TEXT,
    created_by_user_id  BIGINT NOT NULL REFERENCES users(user_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_fin_tx_patient ON financial_transactions(patient_id, transaction_date DESC);
CREATE INDEX idx_fin_tx_invoice ON financial_transactions(invoice_id) WHERE invoice_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 8. Case Financial Audits, Payment Rules & Specialist Payments
-- -----------------------------------------------------------------------------

CREATE TABLE case_audits (
    case_audit_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    audit_code               VARCHAR(32) NOT NULL UNIQUE,
    case_id                  BIGINT NOT NULL REFERENCES clinical_cases(case_id),
    estimated_cost_snapshot  NUMERIC(12, 2) NOT NULL CHECK (estimated_cost_snapshot >= 0),
    actual_cost_snapshot     NUMERIC(12, 2) NOT NULL CHECK (actual_cost_snapshot >= 0),
    variance_amount          NUMERIC(12, 2) GENERATED ALWAYS AS (actual_cost_snapshot - estimated_cost_snapshot) STORED,
    audit_status             VARCHAR(24) NOT NULL DEFAULT 'PENDING'
                             CHECK (audit_status IN ('PENDING', 'APPROVED', 'REVISION_REQUIRED', 'REJECTED')),
    audited_by_user_id       BIGINT NOT NULL REFERENCES users(user_id),
    audited_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    audit_notes              TEXT
);

CREATE INDEX idx_case_audits_case ON case_audits(case_id, audited_at DESC);

CREATE TABLE payment_rules (
    payment_rule_id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    specialist_id       BIGINT REFERENCES specialists(specialist_id),
    specialty_id        BIGINT REFERENCES specialties(specialty_id),
    calculation_type    VARCHAR(32) NOT NULL
                        CHECK (calculation_type IN (
                            'PERCENTAGE_OF_ACTUAL_COST',
                            'FIXED_FEE_PER_CASE',
                            'FIXED_FEE_PER_PROCEDURE'
                        )),
    rate_percentage     NUMERIC(5, 2) CHECK (rate_percentage >= 0 AND rate_percentage <= 100),
    fixed_amount        NUMERIC(12, 2) CHECK (fixed_amount >= 0),
    effective_from      DATE NOT NULL DEFAULT CURRENT_DATE,
    effective_to        DATE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_user_id  BIGINT REFERENCES users(user_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (specialist_id IS NOT NULL OR specialty_id IS NOT NULL),
    CHECK (effective_to IS NULL OR effective_to >= effective_from),
    CHECK (
        (calculation_type = 'PERCENTAGE_OF_ACTUAL_COST' AND rate_percentage IS NOT NULL AND fixed_amount IS NULL)
        OR (calculation_type IN ('FIXED_FEE_PER_CASE', 'FIXED_FEE_PER_PROCEDURE') AND fixed_amount IS NOT NULL AND rate_percentage IS NULL)
    )
);

CREATE INDEX idx_payment_rules_lookup
    ON payment_rules(specialist_id, specialty_id, is_active, effective_from DESC);

CREATE TABLE specialist_payments (
    payment_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_code         VARCHAR(32) NOT NULL UNIQUE,
    specialist_id        BIGINT NOT NULL REFERENCES specialists(specialist_id),
    case_id              BIGINT NOT NULL REFERENCES clinical_cases(case_id),
    case_audit_id        BIGINT NOT NULL REFERENCES case_audits(case_audit_id),
    payment_rule_id      BIGINT NOT NULL REFERENCES payment_rules(payment_rule_id),
    eligible_amount      NUMERIC(12, 2) NOT NULL CHECK (eligible_amount >= 0),
    calculation_basis    VARCHAR(64) NOT NULL,
    applied_rate         NUMERIC(12, 2) NOT NULL CHECK (applied_rate >= 0),
    calculated_amount    NUMERIC(12, 2) NOT NULL CHECK (calculated_amount >= 0),
    status               VARCHAR(20) NOT NULL DEFAULT 'CALCULATED'
                         CHECK (status IN ('CALCULATED', 'APPROVED', 'RECORDED_PAID', 'CANCELLED')),
    calculated_by_user_id BIGINT NOT NULL REFERENCES users(user_id),
    calculated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    approved_by_user_id  BIGINT REFERENCES users(user_id),
    approved_at          TIMESTAMPTZ,
    payment_reference    VARCHAR(100),
    notes                TEXT
);

-- Prevent duplicate active specialist payments for the same case & specialist
CREATE UNIQUE INDEX idx_specialist_payments_unique_active
    ON specialist_payments(case_id, specialist_id)
    WHERE status <> 'CANCELLED';

-- Enforce BR-10: payment allowed only for COMPLETED/AUDITED/CLOSED cases with an APPROVED audit
CREATE OR REPLACE FUNCTION fn_validate_specialist_payment_eligibility()
RETURNS TRIGGER AS $$
DECLARE
    v_case_status  VARCHAR(24);
    v_audit_status VARCHAR(24);
    v_audit_case   BIGINT;
BEGIN
    SELECT status INTO v_case_status
    FROM clinical_cases
    WHERE case_id = NEW.case_id;

    SELECT audit_status, case_id INTO v_audit_status, v_audit_case
    FROM case_audits
    WHERE case_audit_id = NEW.case_audit_id;

    IF v_case_status NOT IN ('COMPLETED', 'AUDITED', 'CLOSED') THEN
        RAISE EXCEPTION 'Case % with status % is not eligible for specialist payment',
            NEW.case_id, v_case_status;
    END IF;

    IF v_audit_case IS DISTINCT FROM NEW.case_id OR v_audit_status <> 'APPROVED' THEN
        RAISE EXCEPTION 'Specialist payment requires an APPROVED CaseAudit for case %', NEW.case_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_specialist_payments_eligibility
    BEFORE INSERT OR UPDATE OF case_id, case_audit_id
    ON specialist_payments
    FOR EACH ROW EXECUTE FUNCTION fn_validate_specialist_payment_eligibility();

-- -----------------------------------------------------------------------------
-- 9. Immutable Audit Log
-- -----------------------------------------------------------------------------

CREATE TABLE audit_logs (
    audit_log_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id  BIGINT REFERENCES users(user_id),
    entity_type    VARCHAR(64) NOT NULL,
    entity_id      VARCHAR(64) NOT NULL,
    action         VARCHAR(32) NOT NULL
                   CHECK (action IN (
                       'CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE', 'APPROVE', 'REJECT',
                       'LOCK_ACQUIRE', 'LOCK_RENEW', 'LOCK_RELEASE', 'LOCK_EXPIRE', 'LOCK_OVERRIDE',
                       'CALCULATE_PAYMENT', 'ACCESS_DENIED', 'LOGIN', 'LOGOUT'
                   )),
    occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    previous_value JSONB,
    new_value      JSONB,
    reason         TEXT,
    ip_address     VARCHAR(45)
);

CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id, occurred_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_user_id, occurred_at DESC);
CREATE INDEX idx_audit_logs_occurred ON audit_logs(occurred_at DESC);

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- 10. Reporting & Reconciliation Views (Appendices E & H)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE VIEW v_case_financial_summary AS
WITH est AS (
    SELECT case_id, COALESCE(SUM(estimated_cost), 0.00) AS total_estimated_cost
    FROM treatment_plans
    WHERE approval_status NOT IN ('REJECTED', 'SUPERSEDED')
    GROUP BY case_id
),
act AS (
    SELECT
        case_id,
        COALESCE(SUM(actual_amount), 0.00) AS total_actual_cost,
        COALESCE(SUM(actual_amount) FILTER (WHERE is_eligible_for_remuneration), 0.00) AS eligible_actual_cost
    FROM case_actual_costs
    GROUP BY case_id
),
bud AS (
    SELECT case_id, COALESCE(SUM(approved_amount), 0.00) AS approved_case_budget
    FROM budgets
    WHERE scope = 'CASE' AND approval_status = 'APPROVED'
    GROUP BY case_id
),
inv AS (
    SELECT case_id, COALESCE(SUM(total_amount), 0.00) AS total_invoiced
    FROM invoices
    WHERE status <> 'VOID' AND case_id IS NOT NULL
    GROUP BY case_id
)
SELECT
    c.case_id,
    c.case_code,
    c.patient_id,
    s.name AS specialty_name,
    c.status AS case_status,
    COALESCE(est.total_estimated_cost, 0.00) AS estimated_cost,
    COALESCE(act.total_actual_cost, 0.00) AS actual_cost,
    COALESCE(act.total_actual_cost, 0.00) - COALESCE(est.total_estimated_cost, 0.00) AS cost_variance,
    COALESCE(act.eligible_actual_cost, 0.00) AS eligible_actual_cost,
    COALESCE(bud.approved_case_budget, 0.00) AS approved_case_budget,
    COALESCE(inv.total_invoiced, 0.00) AS total_invoiced
FROM clinical_cases c
JOIN specialties s ON s.specialty_id = c.specialty_id
LEFT JOIN est ON est.case_id = c.case_id
LEFT JOIN act ON act.case_id = c.case_id
LEFT JOIN bud ON bud.case_id = c.case_id
LEFT JOIN inv ON inv.case_id = c.case_id;

CREATE OR REPLACE VIEW v_patient_financial_summary AS
WITH case_totals AS (
    SELECT
        patient_id,
        COALESCE(SUM(estimated_cost), 0.00) AS total_estimated_cost,
        COALESCE(SUM(actual_cost), 0.00) AS total_actual_cost
    FROM v_case_financial_summary
    GROUP BY patient_id
),
pat_budget AS (
    SELECT patient_id, COALESCE(SUM(approved_amount), 0.00) AS approved_patient_budget
    FROM budgets
    WHERE scope = 'PATIENT' AND approval_status = 'APPROVED'
    GROUP BY patient_id
),
inv_totals AS (
    SELECT patient_id, COALESCE(SUM(total_amount), 0.00) AS total_invoiced
    FROM invoices
    WHERE status <> 'VOID'
    GROUP BY patient_id
),
pay_totals AS (
    SELECT
        patient_id,
        COALESCE(SUM(
            CASE
                WHEN transaction_type = 'PAYMENT' THEN amount
                WHEN transaction_type = 'REFUND' THEN -amount
                ELSE 0
            END
        ), 0.00) AS net_amount_paid
    FROM financial_transactions
    WHERE status = 'POSTED'
    GROUP BY patient_id
)
SELECT
    p.patient_id,
    p.patient_code,
    p.first_name || ' ' || p.last_name AS patient_name,
    COALESCE(pb.approved_patient_budget, 0.00) AS approved_patient_budget,
    COALESCE(ct.total_estimated_cost, 0.00) AS total_estimated_cost,
    COALESCE(ct.total_actual_cost, 0.00) AS total_actual_cost,
    COALESCE(pb.approved_patient_budget, 0.00) - COALESCE(ct.total_actual_cost, 0.00) AS remaining_budget,
    COALESCE(it.total_invoiced, 0.00) AS total_invoiced,
    COALESCE(pt.net_amount_paid, 0.00) AS total_amount_paid,
    COALESCE(it.total_invoiced, 0.00) - COALESCE(pt.net_amount_paid, 0.00) AS outstanding_balance
FROM patients p
LEFT JOIN case_totals ct ON ct.patient_id = p.patient_id
LEFT JOIN pat_budget pb ON pb.patient_id = p.patient_id
LEFT JOIN inv_totals it ON it.patient_id = p.patient_id
LEFT JOIN pay_totals pt ON pt.patient_id = p.patient_id;

CREATE OR REPLACE VIEW v_admin_dashboard_kpis AS
SELECT
    (SELECT COUNT(*) FROM patients) AS registered_patients,
    (SELECT COUNT(*) FROM appointments
     WHERE scheduled_start::date = CURRENT_DATE
       AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED')) AS todays_appointments,
    (SELECT COUNT(*) FROM clinical_cases
     WHERE status IN ('OPEN', 'IN_PROGRESS', 'SUBMITTED_FOR_AUDIT')) AS active_cases,
    (SELECT COALESCE(SUM(GREATEST(outstanding_balance, 0)), 0.00)
     FROM v_patient_financial_summary) AS total_outstanding_payments;
```

---

## 4. Reference Configuration Seed (Roles, Settings & Specialty Templates)

```sql
INSERT INTO roles (role_code, display_name, description) VALUES
    ('ADMIN_RECEPTIONIST', 'Administrator / Receptionist', 'Patient registration, scheduling, reminders, directory, operational reporting'),
    ('DENTIST',            'Dentist',                      'Dental cases, dental clinical forms, treatment plans, estimates, actuals'),
    ('PODIATRIST',         'Podiatrist',                   'Podiatry cases, foot assessments, treatment plans, estimates, actuals'),
    ('OTHER_SPECIALIST',   'Other Specialist',             'Configurable specialty clinical forms and assigned cases'),
    ('FINANCE_ACCOUNTANT', 'Finance / Accountant',         'Budgets, invoicing, patient payments, case audits, specialist payments'),
    ('SYSTEM_ADMIN',       'System Administrator',         'Users, roles, specialties, payment rules, lock overrides, audit logs');

INSERT INTO system_settings (setting_key, setting_value, description) VALUES
    ('record_lock_lease_minutes',     '15'::jsonb,       'Default lease duration for patient edit locks (Appendix G)'),
    ('record_lock_read_only_allowed', 'true'::jsonb,     'Allow authorized read-only viewing while a patient record is locked'),
    ('default_reminder_lead_minutes', '1440'::jsonb,     'Default reminder lead time (24 hours before appointment)'),
    ('currency_code',                 '"EUR"'::jsonb,    'Display currency code for financial reporting');

INSERT INTO specialties (code, name, department_name, case_code_prefix, description, clinical_template_schema) VALUES
    (
        'DENTISTRY', 'Dentistry', 'Dentistry', 'DEN',
        'Oral examinations, restorative care, dental imaging, and odontogram charting',
        '{
            "type": "object",
            "properties": {
                "affected_teeth_fdi": { "type": "array", "items": { "type": "string" } },
                "treatment_type": { "type": "string" },
                "odontogram_annotations": { "type": "object" },
                "radiograph_findings": { "type": "string" },
                "periodontal_notes": { "type": "string" }
            },
            "required": ["affected_teeth_fdi", "treatment_type"]
        }'::jsonb
    ),
    (
        'PODIATRY', 'Podiatry', 'Podiatry', 'POD',
        'Foot, ankle, gait, plantar pressure, mobility, skin, and nail assessments',
        '{
            "type": "object",
            "properties": {
                "affected_area": { "type": "string", "enum": ["LEFT_FOOT", "RIGHT_FOOT", "BILATERAL", "ANKLE", "OTHER"] },
                "treatment_type": { "type": "string" },
                "gait_assessment": { "type": "string" },
                "pressure_distribution": { "type": "string" },
                "mobility_assessment": { "type": "string" },
                "skin_assessment": { "type": "string" },
                "nail_assessment": { "type": "string" },
                "foot_diagram_annotations": { "type": "object" }
            },
            "required": ["affected_area", "treatment_type"]
        }'::jsonb
    );
```
