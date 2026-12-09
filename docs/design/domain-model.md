# Domain model

Classes used by the app (same ideas as the database tables).

```mermaid
classDiagram
  class User {
    userId
    username
    role
    isActive
  }
  class Specialty {
    specialtyId
    code
    ratePercent
  }
  class Specialist {
    specialistId
    licenseNumber
  }
  class Patient {
    patientId
    patientCode
    fullName
    version
  }
  class RecordLock {
    lockId
    lockToken
    expiresAt
    status
  }
  class Case {
    caseId
    caseCode
    status
    financeApproved
  }
  class ClinicalRecord {
    recordId
    visitDate
    specialtyData
  }
  class TreatmentPlan {
    planId
    estimatedCost
  }
  class Appointment {
    appointmentId
    scheduledStart
    status
  }
  class Budget {
    budgetId
    scope
    approvedAmount
  }
  class Invoice {
    invoiceId
    totalAmount
    status
  }
  class FinancialTransaction {
    transactionId
    type
    amount
  }
  class SpecialistPayment {
    paymentId
    calculatedAmount
    status
  }
  class AuditLog {
    auditLogId
    action
    occurredAt
  }

  User "1" --> "0..1" Specialist : profile
  Specialty "1" --> "*" Specialist
  Specialty "1" --> "*" Case
  Patient "1" --> "*" Case
  Specialist "1" --> "*" Case : responsible
  Patient "1" --> "*" RecordLock
  User "1" --> "*" RecordLock : holds
  Case "1" --> "*" ClinicalRecord
  Case "1" --> "*" TreatmentPlan
  Patient "1" --> "*" Appointment
  Specialist "1" --> "*" Appointment
  Patient "1" --> "*" Budget
  Patient "1" --> "*" Invoice
  Patient "1" --> "*" FinancialTransaction
  Specialist "1" --> "*" SpecialistPayment
  Case "1" --> "*" SpecialistPayment
  User "1" --> "*" AuditLog : actor
```

## Notes

- One patient can have many cases (different specialties).
- `ClinicalRecord.specialtyData` holds dentistry or podiatry fields as JSON.
- `RecordLock` stops two people editing the same patient at once.
- Money path: Budget / TreatmentPlan estimate -> actual transaction -> invoice/payment -> specialist payment.
