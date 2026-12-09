# Simplified ER Diagram — Medical Center Management System

Simplified ER diagram for presentation. Implemented SQL: [`../../db/schema.sql`](../../db/schema.sql).

```mermaid
erDiagram
    User ||--o| Specialist : "has profile"
    Specialty ||--o{ Specialist : groups
    Specialty ||--o{ Case : categorizes

    Patient ||--o{ Case : owns
    Specialist ||--o{ Case : supervises

    Patient ||--o{ Appointment : books
    Specialist ||--o{ Appointment : conducts
    Case ||--o{ Appointment : "linked to"

    Case ||--o{ ClinicalRecord : contains
    Case ||--o{ TreatmentPlan : proposes
    Case ||--o{ Attachment : stores
    ClinicalRecord ||--o{ Attachment : captures
    User ||--o{ Attachment : uploads

    Patient ||--o{ Budget : allocates
    Case ||--o{ Budget : "scoped to"

    Patient ||--o{ FinancialTransaction : pays
    Case ||--o{ FinancialTransaction : "applies to"

    Specialist ||--o{ SpecialistPayment : receives
    Case ||--o{ SpecialistPayment : generates

    Patient ||--o{ RecordLock : locked
    User ||--o{ RecordLock : holds

    User ||--o{ AuditLog : triggers

    User {
        bigint user_id PK
        varchar username
        varchar role
        boolean is_active
    }

    Patient {
        bigint patient_id PK
        varchar patient_code
        varchar full_name
        date date_of_birth
    }

    Specialty {
        bigint specialty_id PK
        varchar code
        varchar name
    }

    Specialist {
        bigint specialist_id PK
        bigint user_id FK
        bigint specialty_id FK
        varchar license_number
    }

    Case {
        bigint case_id PK
        varchar case_code
        bigint patient_id FK
        bigint specialty_id FK
        varchar status
    }

    Appointment {
        bigint appointment_id PK
        bigint patient_id FK
        bigint specialist_id FK
        timestamptz scheduled_start
        varchar status
    }

    ClinicalRecord {
        bigint record_id PK
        bigint case_id FK
        date visit_date
        jsonb specialty_data
    }

    TreatmentPlan {
        bigint plan_id PK
        bigint case_id FK
        numeric estimated_cost
        varchar approval_status
    }

    Attachment {
        bigint attachment_id PK
        bigint case_id FK
        varchar category
        varchar file_name
    }

    Budget {
        bigint budget_id PK
        bigint patient_id FK
        bigint case_id FK
        numeric approved_amount
        varchar scope
    }

    FinancialTransaction {
        bigint transaction_id PK
        bigint patient_id FK
        bigint case_id FK
        varchar transaction_type
        numeric amount
    }

    SpecialistPayment {
        bigint payment_id PK
        bigint specialist_id FK
        bigint case_id FK
        numeric calculated_amount
        varchar status
    }

    RecordLock {
        bigint lock_id PK
        bigint patient_id FK
        bigint locked_by_user_id FK
        varchar status
        timestamptz expires_at
    }

    AuditLog {
        bigint audit_log_id PK
        bigint actor_user_id FK
        varchar entity_type
        varchar action
        timestamptz occurred_at
    }
```

## What was simplified

- Dental and podiatry subtype tables collapsed into `ClinicalRecord.specialty_data`
- Invoices and actual costs folded into `FinancialTransaction` (one money-movement concept)
- Dropped supporting tables: roles, rooms, reminders, plan items, payment rules, case audits, lock requests, system settings
- No triggers, views, or indexes shown
