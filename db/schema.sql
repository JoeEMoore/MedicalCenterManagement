-- =============================================================================
-- DATABASE STRUCTURE (schema)
-- This file creates all tables, rules, and triggers for the course app.
--
-- How to read it:
--   PRIMARY KEY  = unique id for each row
--   REFERENCES   = link to another table (foreign key)
--   CHECK        = only allow certain values
--   UNIQUE       = no duplicates in that column
--
-- Big picture links:
--   User → Specialist → Specialty
--   Patient → Case → ClinicalRecord / TreatmentPlan / Attachment
--   Patient → Appointment / Budget / Invoice / FinancialTransaction / RecordLock
--   Specialist + Case → SpecialistPayment
-- =============================================================================

-- Needed so lock tokens can be random UUIDs
CREATE EXTENSION IF NOT EXISTS pgcrypto;


-- ---------------------------------------------------------------------------
-- USERS = login accounts
-- role decides what the person is allowed to do in the app
-- ---------------------------------------------------------------------------
CREATE TABLE users (
    user_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, -- auto id
    username        VARCHAR(64)  NOT NULL UNIQUE,                    -- login name
    email           VARCHAR(255) NOT NULL UNIQUE,
    full_name       VARCHAR(150) NOT NULL,
    password_hash   TEXT         NOT NULL,                           -- stored hashed, not plain text
    role            VARCHAR(32)  NOT NULL                            -- access-control role
                    CHECK (role IN (
                        'ADMIN_RECEPTIONIST', 'DENTIST', 'PODIATRIST',
                        'OTHER_SPECIALIST', 'FINANCE_ACCOUNTANT', 'SYSTEM_ADMIN'
                    )),
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,              -- false = cannot log in
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);


-- ---------------------------------------------------------------------------
-- SYSTEM SETTINGS = simple key/value config
-- Example: lock_lease_minutes = how long an edit lock lasts
-- ---------------------------------------------------------------------------
CREATE TABLE system_settings (
    setting_key    VARCHAR(64) PRIMARY KEY,
    setting_value  TEXT NOT NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- ---------------------------------------------------------------------------
-- SPECIALTIES = dentistry, podiatry, etc.
-- code          = short id used in code (DENTISTRY)
-- case_code_prefix = used to build case codes like DEN-001
-- specialist_rate_percent = default doctor pay % (60)
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- SPECIALISTS = a user who treats patients in one specialty
-- Links: user_id → users, specialty_id → specialties
-- ---------------------------------------------------------------------------
CREATE TABLE specialists (
    specialist_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL UNIQUE REFERENCES users(user_id),           -- one specialist profile per user
    specialty_id    BIGINT NOT NULL REFERENCES specialties(specialty_id),       -- which specialty they practice
    license_number  VARCHAR(64) UNIQUE
);


-- Counter used when creating new patient codes (PAT-0001, PAT-0002, ...)
CREATE SEQUENCE seq_patient_code START WITH 1 INCREMENT BY 1;


-- ---------------------------------------------------------------------------
-- PATIENTS = people under care
-- version = bumps on each save; used with locks so two tabs cannot overwrite
-- ---------------------------------------------------------------------------
CREATE TABLE patients (
    patient_id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_code           VARCHAR(32)  NOT NULL UNIQUE,             -- public id like PAT-0001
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


-- ---------------------------------------------------------------------------
-- RECORD LOCKS = "only one person may edit this patient right now"
-- Links: patient_id → patients, locked_by_user_id → users
-- lock_token = secret given to the holder; edits must send this token
-- ACTIVE status means the hold is currently on
-- ---------------------------------------------------------------------------
CREATE TABLE record_locks (
    lock_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id         BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    locked_by_user_id  BIGINT NOT NULL REFERENCES users(user_id),
    lock_token         UUID   NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    locked_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at         TIMESTAMPTZ NOT NULL,                          -- lease end time
    released_at        TIMESTAMPTZ,                                  -- filled when released
    status             VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                       CHECK (status IN ('ACTIVE', 'RELEASED', 'EXPIRED')),
    CHECK (expires_at > locked_at)
);

-- Rule: only ONE active lock per patient at a time
CREATE UNIQUE INDEX idx_record_locks_one_active
    ON record_locks(patient_id) WHERE status = 'ACTIVE';


-- ---------------------------------------------------------------------------
-- LOCK ACCESS REQUESTS = "please release when you can"
-- Used when someone else holds the lock and you want a turn
-- ---------------------------------------------------------------------------
CREATE TABLE lock_access_requests (
    request_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id           BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    requested_by_user_id BIGINT NOT NULL REFERENCES users(user_id),
    note                 TEXT,
    status               VARCHAR(20) NOT NULL DEFAULT 'WAITING'
                         CHECK (status IN ('WAITING', 'CANCELLED', 'FULFILLED')),
    requested_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);


-- ---------------------------------------------------------------------------
-- CASES = one treatment episode for one patient in one specialty
-- Example: DEN-001 dentistry case + POD-001 podiatry case for same patient
-- Links: patient, specialty, responsible specialist, optional finance approver
-- ---------------------------------------------------------------------------
CREATE TABLE cases (
    case_id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    case_code                  VARCHAR(32) NOT NULL UNIQUE,          -- e.g. DEN-001
    patient_id                 BIGINT NOT NULL REFERENCES patients(patient_id),
    specialty_id               BIGINT NOT NULL REFERENCES specialties(specialty_id),
    responsible_specialist_id  BIGINT NOT NULL REFERENCES specialists(specialist_id),
    status                     VARCHAR(24) NOT NULL DEFAULT 'OPEN'
                               CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED')),
    primary_diagnosis          TEXT,
    finance_approved           BOOLEAN NOT NULL DEFAULT FALSE,       -- needed before specialist payout
    finance_approved_by        BIGINT REFERENCES users(user_id),
    finance_approved_at        TIMESTAMPTZ,
    opened_date                DATE NOT NULL DEFAULT CURRENT_DATE,
    completed_date             DATE,
    CHECK (completed_date IS NULL OR completed_date >= opened_date)
);


-- ---------------------------------------------------------------------------
-- CLINICAL RECORDS = notes from a visit
-- specialty_data = JSON bag for teeth/foot fields (keeps schema simple)
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- TREATMENT PLANS = planned work + estimated cost
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- ATTACHMENTS = files linked to a patient and a case (x-ray, photo, report)
-- ---------------------------------------------------------------------------
CREATE TABLE attachments (
    attachment_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id      BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    case_id         BIGINT NOT NULL REFERENCES cases(case_id) ON DELETE CASCADE,
    category        VARCHAR(32) NOT NULL DEFAULT 'OTHER'
                    CHECK (category IN ('XRAY', 'PHOTOGRAPH', 'ASSESSMENT_IMAGE', 'REPORT', 'OTHER')),
    file_name       VARCHAR(255) NOT NULL,
    description     TEXT,
    storage_key     TEXT NOT NULL UNIQUE,                            -- where the file is stored on disk
    uploaded_by     BIGINT REFERENCES users(user_id),
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);


CREATE SEQUENCE seq_appointment_code START WITH 1001 INCREMENT BY 1;


-- ---------------------------------------------------------------------------
-- APPOINTMENTS = booked visits
-- Reminder_* columns are for the mock reminder demo (no real SMS/email)
-- ---------------------------------------------------------------------------
CREATE TABLE appointments (
    appointment_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appointment_code    VARCHAR(32) NOT NULL UNIQUE,                 -- e.g. APT-1001
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    specialist_id       BIGINT NOT NULL REFERENCES specialists(specialist_id),
    specialty_id        BIGINT NOT NULL REFERENCES specialties(specialty_id),
    case_id             BIGINT REFERENCES cases(case_id) ON DELETE SET NULL, -- optional link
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


-- ---------------------------------------------------------------------------
-- BUDGETS = money allowed
-- scope PATIENT = whole patient envelope
-- scope CASE    = money for one case (case_id required)
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- INVOICES = bills issued to the patient
-- ---------------------------------------------------------------------------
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


-- ---------------------------------------------------------------------------
-- FINANCIAL TRANSACTIONS = money movements
-- ACTUAL  = real treatment cost
-- PAYMENT = patient paid the clinic
-- REFUND  = money returned
-- ---------------------------------------------------------------------------
CREATE TABLE financial_transactions (
    transaction_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id          BIGINT NOT NULL REFERENCES patients(patient_id),
    case_id             BIGINT REFERENCES cases(case_id) ON DELETE SET NULL,
    invoice_id          BIGINT REFERENCES invoices(invoice_id) ON DELETE SET NULL,
    transaction_type    VARCHAR(20) NOT NULL
                        CHECK (transaction_type IN ('ACTUAL', 'PAYMENT', 'REFUND')),
    amount              NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    variance_reason     TEXT,                                        -- why actual ≠ estimate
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


-- ---------------------------------------------------------------------------
-- SPECIALIST PAYMENTS = what the clinic owes a doctor for a case
-- Usually: actual_basis × rate_percent (e.g. 180 × 60% = 108)
-- ---------------------------------------------------------------------------
CREATE TABLE specialist_payments (
    payment_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_code         VARCHAR(32) NOT NULL UNIQUE,                -- e.g. PAY-001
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

-- Rule: one live payout row per specialist+case (cancelled ones ignored)
CREATE UNIQUE INDEX idx_specialist_payments_one_active
    ON specialist_payments(case_id, specialist_id)
    WHERE status <> 'CANCELLED';


-- ---------------------------------------------------------------------------
-- AUDIT LOGS = history of important actions (who did what, when)
-- Append-only: a trigger blocks UPDATE and DELETE
-- ---------------------------------------------------------------------------
CREATE TABLE audit_logs (
    audit_log_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_user_id  BIGINT REFERENCES users(user_id),                 -- who did it (can be null)
    entity_type    VARCHAR(64) NOT NULL,                             -- e.g. PATIENT, CASE
    entity_id      VARCHAR(64) NOT NULL,                             -- which row
    action         VARCHAR(32) NOT NULL,                             -- e.g. CREATE, APPROVE
    occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    details        JSONB,
    reason         TEXT
);


-- =============================================================================
-- TRIGGERS = automatic database rules
--   1. Audit protect
--   2. Patient code lock
--   3. Specialty match
--   4. Complete date
--   5. Release time
--   6. No double booking
-- =============================================================================

-- 1. Audit protect — nobody can change or delete audit history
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

-- 2. Patient code lock — PAT-XXXX never changes after create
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

-- 3. Specialty match — dentist cannot be responsible for a podiatry case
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

-- 4. Complete date — when status becomes COMPLETED, fill completed_date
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

-- 5. Release time — when a lock is RELEASED, fill released_at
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

-- 6. No double booking — same specialist cannot have two overlapping live appointments
CREATE OR REPLACE FUNCTION fn_appointments_no_double_booking()
RETURNS TRIGGER AS $$
DECLARE
    conflict_code VARCHAR(32);
    new_end TIMESTAMPTZ;
BEGIN
    -- Finished/cancelled slots do not block the calendar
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


-- ---------------------------------------------------------------------------
-- Starter rows that every fresh database needs
-- ---------------------------------------------------------------------------
INSERT INTO system_settings (setting_key, setting_value) VALUES
    ('lock_lease_minutes', '15');   -- edit locks last 15 minutes by default

INSERT INTO specialties (code, name, department_name, case_code_prefix, payment_calc_type, specialist_rate_percent, fixed_fee_amount) VALUES
    ('DENTISTRY', 'Dentistry', 'Dentistry Department', 'DEN', 'PERCENTAGE', 60.00, NULL),
    ('PODIATRY',  'Podiatry',  'Podiatry Department',  'POD', 'PERCENTAGE', 60.00, NULL);
