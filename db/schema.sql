-- =============================================================================
-- Medical Center Management System — Course Schema (simplified, FR-complete)
-- =============================================================================
-- Relationship legend (FK → parent):
--   users                ← login accounts / actors (roles on the row)
--   specialties          ← clinical departments (code e.g. DENTISTRY)
--   specialists          ← User 1—1 Specialist; Specialist N—1 Specialty
--   patients             ← people under care (no FK parent)
--   cases                ← Patient + Specialty + responsible Specialist
--   clinical_records     ← Case (visit notes + specialty_data JSON)
--   treatment_plans      ← Case (estimates)
--   attachments          ← Patient + Case (+ optional uploader User)
--   appointments         ← Patient + Specialist + Specialty (+ optional Case)
--   budgets              ← Patient; optional Case when scope = CASE
--   invoices             ← Patient (+ optional Case / creator User)
--   financial_transactions ← Patient (+ optional Case / Invoice / creator)
--   specialist_payments  ← Specialist + Case (+ optional approver User)
--   record_locks         ← Patient + locking User (one ACTIVE lock per patient)
--   lock_access_requests ← Patient + requesting User
--   audit_logs           ← optional actor User (append-only)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Login accounts. role drives RBAC; no parent table.
CREATE TABLE users (
    user_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username        VARCHAR(64)  NOT NULL UNIQUE,
    email           VARCHAR(255) NOT NULL UNIQUE,
    full_name       VARCHAR(150) NOT NULL,
    password_hash   TEXT         NOT NULL,
    role            VARCHAR(32)  NOT NULL
                    CHECK (role IN (
                        'ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST',
                        'OTHER_SPECIALIST', 'FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'
                    )),
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Key/value config (e.g. lock lease minutes). Standalone.
CREATE TABLE system_settings (
    setting_key    VARCHAR(64) PRIMARY KEY,
    setting_value  TEXT NOT NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Clinical specialty catalog. code is the short unique id (DENTISTRY, PODIATRY).
-- case_code_prefix feeds case codes (DEN-001, POD-001). Standalone parent.
CREATE TABLE specialties (
    specialty_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code                    VARCHAR(32)  NOT NULL UNIQUE,
    name                    VARCHAR(100) NOT NULL UNIQUE,
    department_name         VARCHAR(100) NOT NULL,
    case_code_prefix        VARCHAR(10)  NOT NULL UNIQUE,
    payment_calc_type       VARCHAR(20)  NOT NULL DEFAULT 'PERCENTAGE'
                            CHECK (payment_calc_type IN ('PERCENTAGE', 'FIXED_FEE')),
    specialist_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 60.00
                            CHECK (specialist_rate_percent >= 0 AND specialist_rate_percent <= 100),
    fixed_fee_amount        NUMERIC(12, 2) CHECK (fixed_fee_amount IS NULL OR fixed_fee_amount >= 0),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE
);

-- Clinician profile: each row is one User practicing one Specialty.
-- Rel: specialists.user_id      → users.user_id           (1 User : 0..1 Specialist)
-- Rel: specialists.specialty_id → specialties.specialty_id (N Specialists : 1 Specialty)
CREATE TABLE specialists (
    specialist_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL UNIQUE REFERENCES users(user_id),
    specialty_id    BIGINT NOT NULL REFERENCES specialties(specialty_id),
    license_number  VARCHAR(64) UNIQUE
);

CREATE SEQUENCE seq_patient_code START WITH 1 INCREMENT BY 1;

-- Patient demographics. version supports optimistic concurrency with locks.
-- Standalone parent for cases, appointments, budgets, locks, etc.
CREATE TABLE patients (
    patient_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_code           VARCHAR(32)  NOT NULL UNIQUE,
    full_name              VARCHAR(150) NOT NULL,
    date_of_birth          DATE         NOT NULL CHECK (date_of_birth <= CURRENT_DATE),
    phone                  VARCHAR(40),
    email                  VARCHAR(255),
    address                TEXT,
    emergency_contact      VARCHAR(200),
    medical_notes          TEXT,
    version                INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at             TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Concurrent edit lock on a patient record (15-min lease via settings).
-- Rel: record_locks.patient_id        → patients.patient_id  (N locks history : 1 Patient)
-- Rel: record_locks.locked_by_user_id → users.user_id        (N locks : 1 User holder)
-- Partial unique index: at most one ACTIVE lock per patient.
CREATE TABLE record_locks (
    lock_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id         BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    locked_by_user_id  BIGINT NOT NULL REFERENCES users(user_id),
    lock_token         UUID   NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    locked_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at         TIMESTAMPTZ NOT NULL,
    released_at        TIMESTAMPTZ,
    status             VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                       CHECK (status IN ('ACTIVE', 'RELEASED', 'EXPIRED')),
    CHECK (expires_at > locked_at)
);

CREATE UNIQUE INDEX idx_record_locks_one_active
    ON record_locks(patient_id) WHERE status = 'ACTIVE';

-- Queue entry when someone wants the lock held by another user.
-- Rel: lock_access_requests.patient_id           → patients.patient_id
-- Rel: lock_access_requests.requested_by_user_id → users.user_id
CREATE TABLE lock_access_requests (
    request_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id           BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    requested_by_user_id BIGINT NOT NULL REFERENCES users(user_id),
    note                 TEXT,
    status               VARCHAR(20) NOT NULL DEFAULT 'WAITING'
                         CHECK (status IN ('WAITING', 'CANCELLED', 'FULFILLED')),
    requested_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One clinical case for a patient in one specialty (e.g. DEN-001, POD-001).
-- Rel: cases.patient_id                → patients.patient_id       (N Cases : 1 Patient)
-- Rel: cases.specialty_id              → specialties.specialty_id  (N Cases : 1 Specialty)
-- Rel: cases.responsible_specialist_id → specialists.specialist_id (N Cases : 1 Specialist)
-- Rel: cases.finance_approved_by       → users.user_id             (optional approver)
CREATE TABLE cases (
    case_id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_code                  VARCHAR(32) NOT NULL UNIQUE,
    patient_id                 BIGINT NOT NULL REFERENCES patients(patient_id),
    specialty_id               BIGINT NOT NULL REFERENCES specialties(specialty_id),
    responsible_specialist_id  BIGINT NOT NULL REFERENCES specialists(specialist_id),
    status                     VARCHAR(24) NOT NULL DEFAULT 'OPEN'
                               CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED')),
    primary_diagnosis          TEXT,
    finance_approved           BOOLEAN NOT NULL DEFAULT FALSE,
    finance_approved_by        BIGINT REFERENCES users(user_id),
    finance_approved_at        TIMESTAMPTZ,
    opened_date                DATE NOT NULL DEFAULT CURRENT_DATE,
    completed_date             DATE,
    CHECK (completed_date IS NULL OR completed_date >= opened_date)
);

-- Visit / clinical note belonging to a case. specialty_data holds dental/podiatry JSON.
-- Rel: clinical_records.case_id → cases.case_id  (N Records : 1 Case; cascade delete)
CREATE TABLE clinical_records (
    record_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id         BIGINT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
    visit_date      DATE   NOT NULL DEFAULT CURRENT_DATE,
    observations    TEXT,
    doctor_notes    TEXT,
    progress_notes  TEXT,
    specialty_data  JSONB  NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Planned treatment / cost estimate for a case.
-- Rel: treatment_plans.case_id → cases.case_id  (N Plans : 1 Case; cascade delete)
CREATE TABLE treatment_plans (
    plan_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_id          BIGINT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
    summary          TEXT NOT NULL,
    planned_sessions INTEGER NOT NULL DEFAULT 1 CHECK (planned_sessions >= 1),
    estimated_cost   NUMERIC(12, 2) NOT NULL CHECK (estimated_cost >= 0),
    approval_status  VARCHAR(24) NOT NULL DEFAULT 'PROPOSED'
                     CHECK (approval_status IN ('DRAFT', 'PROPOSED', 'APPROVED', 'REJECTED')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Clinical file linked to both the patient and the owning case.
-- Rel: attachments.patient_id  → patients.patient_id  (N Attachments : 1 Patient)
-- Rel: attachments.case_id     → cases.case_id        (N Attachments : 1 Case)
-- Rel: attachments.uploaded_by → users.user_id        (optional uploader)
CREATE TABLE attachments (
    attachment_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id      BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    case_id         BIGINT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
    category        VARCHAR(32) NOT NULL DEFAULT 'OTHER'
                    CHECK (category IN ('XRAY', 'PHOTOGRAPH', 'ASSESSMENT_IMAGE', 'REPORT', 'OTHER')),
    file_name       VARCHAR(255) NOT NULL,
    description     TEXT,
    storage_key     TEXT NOT NULL UNIQUE,
    uploaded_by     BIGINT REFERENCES users(user_id),
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE seq_appointment_code START WITH 1001 INCREMENT BY 1;

-- Scheduled visit. May optionally link to an existing case.
-- Rel: appointments.patient_id         → patients.patient_id
-- Rel: appointments.specialist_id      → specialists.specialist_id
-- Rel: appointments.specialty_id       → specialties.specialty_id
-- Rel: appointments.case_id            → cases.case_id            (optional; null on case delete)
-- Rel: appointments.created_by_user_id → users.user_id            (optional receptionist/admin)
CREATE TABLE appointments (
    appointment_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appointment_code    VARCHAR(32) NOT NULL UNIQUE,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    specialist_id       BIGINT NOT NULL REFERENCES specialists(specialist_id),
    specialty_id        BIGINT NOT NULL REFERENCES specialties(specialty_id),
    case_id             BIGINT REFERENCES cases(case_id) ON DELETE SET NULL,
    scheduled_start     TIMESTAMPTZ NOT NULL,
    duration_minutes    INTEGER NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 480),
    appointment_type    VARCHAR(100) NOT NULL,
    status              VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'MISSED')),
    notes               TEXT,
    reminder_channel    VARCHAR(20) CHECK (reminder_channel IN ('EMAIL', 'SMS', 'MOCK')),
    reminder_lead_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (reminder_lead_minutes >= 0),
    reminder_status     VARCHAR(20) NOT NULL DEFAULT 'NONE'
                        CHECK (reminder_status IN ('NONE', 'SCHEDULED', 'SENT', 'FAILED')),
    reminder_sent_at    TIMESTAMPTZ,
    created_by_user_id  BIGINT REFERENCES users(user_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Approved money envelope: PATIENT-wide or CASE-scoped.
-- Rel: budgets.patient_id → patients.patient_id  (required)
-- Rel: budgets.case_id    → cases.case_id        (required only when scope = CASE)
CREATE TABLE budgets (
    budget_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id       BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id          BIGINT REFERENCES cases(case_id) ON DELETE CASCADE,
    scope            VARCHAR(16) NOT NULL CHECK (scope IN ('PATIENT', 'CASE')),
    approved_amount  NUMERIC(12, 2) NOT NULL CHECK (approved_amount >= 0),
    notes            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (
        (scope = 'PATIENT' AND case_id IS NULL)
        OR (scope = 'CASE' AND case_id IS NOT NULL)
    )
);

CREATE SEQUENCE seq_invoice_number START WITH 1 INCREMENT BY 1;

-- Bill issued to a patient, optionally for one case.
-- Rel: invoices.patient_id → patients.patient_id
-- Rel: invoices.case_id    → cases.case_id      (optional)
-- Rel: invoices.created_by → users.user_id      (optional finance user)
CREATE TABLE invoices (
    invoice_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_number  VARCHAR(40) NOT NULL UNIQUE,
    patient_id      BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id         BIGINT REFERENCES cases(case_id) ON DELETE SET NULL,
    total_amount    NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    status          VARCHAR(20) NOT NULL DEFAULT 'ISSUED'
                    CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID')),
    issued_date     DATE NOT NULL DEFAULT CURRENT_DATE,
    notes           TEXT,
    created_by      BIGINT REFERENCES users(user_id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Money movement: ACTUAL cost, patient PAYMENT, or REFUND.
-- Rel: financial_transactions.patient_id         → patients.patient_id
-- Rel: financial_transactions.case_id            → cases.case_id      (optional)
-- Rel: financial_transactions.invoice_id         → invoices.invoice_id (optional)
-- Rel: financial_transactions.created_by_user_id → users.user_id      (optional)
CREATE TABLE financial_transactions (
    transaction_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id             BIGINT REFERENCES cases(case_id) ON DELETE SET NULL,
    invoice_id          BIGINT REFERENCES invoices(invoice_id) ON DELETE SET NULL,
    transaction_type    VARCHAR(20) NOT NULL
                        CHECK (transaction_type IN ('ACTUAL', 'PAYMENT', 'REFUND')),
    amount              NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    variance_reason     TEXT,
    transaction_date    TIMESTAMPTZ NOT NULL DEFAULT now(),
    payment_method      VARCHAR(32)
                        CHECK (payment_method IS NULL OR payment_method IN (
                            'CASH', 'CARD', 'BANK_TRANSFER', 'INSURANCE', 'OTHER'
                        )),
    notes               TEXT,
    created_by_user_id  BIGINT REFERENCES users(user_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE seq_payment_code START WITH 1 INCREMENT BY 1;

-- Specialist remuneration calculated from a completed/approved case.
-- Rel: specialist_payments.specialist_id       → specialists.specialist_id
-- Rel: specialist_payments.case_id             → cases.case_id
-- Rel: specialist_payments.approved_by_user_id → users.user_id  (optional finance approver)
-- Partial unique: one non-cancelled payment row per (case, specialist).
CREATE TABLE specialist_payments (
    payment_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_code         VARCHAR(32) NOT NULL UNIQUE,
    specialist_id        BIGINT NOT NULL REFERENCES specialists(specialist_id),
    case_id              BIGINT NOT NULL REFERENCES cases(case_id),
    actual_basis         NUMERIC(12, 2) NOT NULL CHECK (actual_basis >= 0),
    calculation_type     VARCHAR(20) NOT NULL
                         CHECK (calculation_type IN ('PERCENTAGE', 'FIXED_FEE')),
    rate_percent         NUMERIC(5, 2),
    fixed_fee_amount     NUMERIC(12, 2),
    calculated_amount    NUMERIC(12, 2) NOT NULL CHECK (calculated_amount >= 0),
    status               VARCHAR(20) NOT NULL DEFAULT 'CALCULATED'
                         CHECK (status IN ('CALCULATED', 'APPROVED', 'PAID', 'CANCELLED')),
    calculated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    approved_by_user_id  BIGINT REFERENCES users(user_id),
    approved_at          TIMESTAMPTZ,
    payment_reference    VARCHAR(100),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_specialist_payments_one_active
    ON specialist_payments(case_id, specialist_id)
    WHERE status <> 'CANCELLED';

-- Append-only security/clinical/finance audit trail.
-- Rel: audit_logs.actor_user_id → users.user_id  (optional; system events may be null)
CREATE TABLE audit_logs (
    audit_log_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id  BIGINT REFERENCES users(user_id),
    entity_type    VARCHAR(64) NOT NULL,
    entity_id      VARCHAR(64) NOT NULL,
    action         VARCHAR(32) NOT NULL,
    occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    details        JSONB,
    reason         TEXT
);

-- =============================================================================
-- Triggers (simple labels)
--   1. Audit protect
--   2. Patient code lock
--   3. Specialty match
--   4. Complete date
--   5. Release time
--   6. No double booking
-- =============================================================================

-- 1. Audit protect — block UPDATE/DELETE on audit_logs
CREATE OR REPLACE FUNCTION fn_prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only; % not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_audit_log_mutation();
COMMENT ON TRIGGER trg_audit_logs_immutable ON audit_logs IS '1. Audit protect';

-- 2. Patient code lock — patient_code cannot change
CREATE OR REPLACE FUNCTION fn_patients_immutable_code()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.patient_code IS DISTINCT FROM OLD.patient_code THEN
        RAISE EXCEPTION 'patient_code is immutable (cannot change % to %)',
            OLD.patient_code, NEW.patient_code;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_patients_immutable_code
    BEFORE UPDATE ON patients
    FOR EACH ROW EXECUTE FUNCTION fn_patients_immutable_code();
COMMENT ON TRIGGER trg_patients_immutable_code ON patients IS '2. Patient code lock';

-- 3. Specialty match — case specialty must match specialist
CREATE OR REPLACE FUNCTION fn_cases_specialty_matches_specialist()
RETURNS TRIGGER AS $$
DECLARE
    specialist_specialty_id BIGINT;
BEGIN
    SELECT specialty_id INTO specialist_specialty_id
    FROM specialists
    WHERE specialist_id = NEW.responsible_specialist_id;

    IF specialist_specialty_id IS NULL THEN
        RAISE EXCEPTION 'responsible specialist % not found', NEW.responsible_specialist_id;
    END IF;

    IF specialist_specialty_id <> NEW.specialty_id THEN
        RAISE EXCEPTION
            'case specialty_id % must match responsible specialist specialty_id %',
            NEW.specialty_id, specialist_specialty_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cases_specialty_matches_specialist
    BEFORE INSERT OR UPDATE OF specialty_id, responsible_specialist_id ON cases
    FOR EACH ROW EXECUTE FUNCTION fn_cases_specialty_matches_specialist();
COMMENT ON TRIGGER trg_cases_specialty_matches_specialist ON cases IS '3. Specialty match';

-- 4. Complete date — set completed_date when status becomes COMPLETED
CREATE OR REPLACE FUNCTION fn_cases_stamp_completed_date()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'COMPLETED'
       AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'COMPLETED')
       AND NEW.completed_date IS NULL THEN
        NEW.completed_date := CURRENT_DATE;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cases_stamp_completed_date
    BEFORE INSERT OR UPDATE OF status, completed_date ON cases
    FOR EACH ROW EXECUTE FUNCTION fn_cases_stamp_completed_date();
COMMENT ON TRIGGER trg_cases_stamp_completed_date ON cases IS '4. Complete date';

-- 5. Release time — set released_at when lock becomes RELEASED
CREATE OR REPLACE FUNCTION fn_record_locks_stamp_released_at()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'RELEASED'
       AND OLD.status IS DISTINCT FROM 'RELEASED'
       AND NEW.released_at IS NULL THEN
        NEW.released_at := now();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_record_locks_stamp_released_at
    BEFORE UPDATE OF status, released_at ON record_locks
    FOR EACH ROW EXECUTE FUNCTION fn_record_locks_stamp_released_at();
COMMENT ON TRIGGER trg_record_locks_stamp_released_at ON record_locks IS '5. Release time';

-- 6. No double booking — specialist cannot overlap PENDING/CONFIRMED slots
CREATE OR REPLACE FUNCTION fn_appointments_no_double_booking()
RETURNS TRIGGER AS $$
DECLARE
    conflict_code VARCHAR(32);
    new_end TIMESTAMPTZ;
BEGIN
    IF NEW.status NOT IN ('PENDING', 'CONFIRMED') THEN
        RETURN NEW;
    END IF;

    new_end := NEW.scheduled_start + make_interval(mins => NEW.duration_minutes);

    SELECT a.appointment_code INTO conflict_code
    FROM appointments a
    WHERE a.specialist_id = NEW.specialist_id
      AND a.status IN ('PENDING', 'CONFIRMED')
      AND (TG_OP = 'INSERT' OR a.appointment_id <> NEW.appointment_id)
      AND a.scheduled_start < new_end
      AND (a.scheduled_start + make_interval(mins => a.duration_minutes)) > NEW.scheduled_start
    LIMIT 1;

    IF conflict_code IS NOT NULL THEN
        RAISE EXCEPTION
            'specialist double-booking: overlaps appointment %',
            conflict_code;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_appointments_no_double_booking
    BEFORE INSERT OR UPDATE OF specialist_id, scheduled_start, duration_minutes, status
    ON appointments
    FOR EACH ROW EXECUTE FUNCTION fn_appointments_no_double_booking();
COMMENT ON TRIGGER trg_appointments_no_double_booking ON appointments IS '6. No double booking';

INSERT INTO system_settings (setting_key, setting_value) VALUES
    ('lock_lease_minutes', '15');

INSERT INTO specialties (code, name, department_name, case_code_prefix, payment_calc_type, specialist_rate_percent, fixed_fee_amount) VALUES
    ('DENTISTRY', 'Dentistry', 'Dentistry Department', 'DEN', 'PERCENTAGE', 60.00, NULL),
    ('PODIATRY',  'Podiatry',  'Podiatry Department',  'POD', 'PERCENTAGE', 60.00, NULL);
