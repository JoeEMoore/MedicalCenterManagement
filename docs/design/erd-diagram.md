# ER diagram

SQL tables live in `db/schema.sql`.

```mermaid
erDiagram
    User ||--o| Specialist : has
    Specialty ||--o{ Specialist : groups
    Specialty ||--o{ Case : categorizes
    Patient ||--o{ Case : owns
    Specialist ||--o{ Case : responsible
    Patient ||--o{ Appointment : books
    Specialist ||--o{ Appointment : conducts
    Case ||--o{ Appointment : linked
    Case ||--o{ ClinicalRecord : contains
    Case ||--o{ TreatmentPlan : plans
    Case ||--o{ Attachment : stores
    Patient ||--o{ Attachment : has
    User ||--o{ Attachment : uploads
    Patient ||--o{ Budget : has
    Case ||--o{ Budget : scoped
    Patient ||--o{ Invoice : billed
    Patient ||--o{ FinancialTransaction : money
    Case ||--o{ FinancialTransaction : money
    Specialist ||--o{ SpecialistPayment : receives
    Case ||--o{ SpecialistPayment : from
    Patient ||--o{ RecordLock : locked
    User ||--o{ RecordLock : holds
    User ||--o{ AuditLog : actor

    User {
        bigint user_id PK
        varchar username
        varchar role
    }
    Patient {
        bigint patient_id PK
        varchar patient_code
        varchar full_name
    }
    Specialty {
        bigint specialty_id PK
        varchar code
    }
    Specialist {
        bigint specialist_id PK
        bigint user_id FK
        bigint specialty_id FK
    }
    Case {
        bigint case_id PK
        varchar case_code
        bigint patient_id FK
        bigint specialty_id FK
    }
    ClinicalRecord {
        bigint record_id PK
        bigint case_id FK
        jsonb specialty_data
    }
    TreatmentPlan {
        bigint plan_id PK
        bigint case_id FK
        numeric estimated_cost
    }
    Appointment {
        bigint appointment_id PK
        bigint patient_id FK
        bigint specialist_id FK
        timestamptz scheduled_start
    }
    Budget {
        bigint budget_id PK
        bigint patient_id FK
        varchar scope
        numeric approved_amount
    }
    Invoice {
        bigint invoice_id PK
        bigint patient_id FK
        numeric total_amount
    }
    FinancialTransaction {
        bigint transaction_id PK
        bigint patient_id FK
        varchar transaction_type
        numeric amount
    }
    SpecialistPayment {
        bigint payment_id PK
        bigint specialist_id FK
        bigint case_id FK
        numeric calculated_amount
    }
    RecordLock {
        bigint lock_id PK
        bigint patient_id FK
        bigint locked_by_user_id FK
        varchar status
    }
    AuditLog {
        bigint audit_log_id PK
        bigint actor_user_id FK
        varchar action
    }
```
