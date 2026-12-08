-- =============================================================================
-- Medical Center Management System — Course Schema (simplified, FR-complete)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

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

-- Simple settings (lock lease minutes, etc.)
CREATE TABLE system_settings (
    setting_key    VARCHAR(64) PRIMARY KEY,
    setting_value  TEXT NOT NULL,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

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

CREATE TABLE specialists (
    specialist_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id         BIGINT NOT NULL UNIQUE REFERENCES users(user_id),
    specialty_id    BIGINT NOT NULL REFERENCES specialties(specialty_id),
    license_number  VARCHAR(64) UNIQUE
);

CREATE SEQUENCE seq_patient_code START WITH 1 INCREMENT BY 1;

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

-- Lightweight access requests (wait / request access messaging)
CREATE TABLE lock_access_requests (
    request_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    patient_id           BIGINT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    requested_by_user_id BIGINT NOT NULL REFERENCES users(user_id),
    note                 TEXT,
    status               VARCHAR(20) NOT NULL DEFAULT 'WAITING'
                         CHECK (status IN ('WAITING', 'CANCELLED', 'FULFILLED')),
    requested_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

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

CREATE OR REPLACE FUNCTION fn_prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only; % not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_audit_log_mutation();

INSERT INTO system_settings (setting_key, setting_value) VALUES
    ('lock_lease_minutes', '15');

INSERT INTO specialties (code, name, department_name, case_code_prefix, payment_calc_type, specialist_rate_percent, fixed_fee_amount) VALUES
    ('DENTISTRY', 'Dentistry', 'Dentistry Department', 'DEN', 'PERCENTAGE', 60.00, NULL),
    ('PODIATRY',  'Podiatry',  'Podiatry Department',  'POD', 'PERCENTAGE', 60.00, NULL);
