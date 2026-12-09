# Use cases

```mermaid
flowchart LR
  R[Receptionist]
  D[Dentist]
  P[Podiatrist]
  F[Finance]
  A[Admin]
  S[System]

  R --> UC1[Register patient]
  R --> UC2[Book appointment]
  R --> UC3[Dispatch reminders]
  D --> UC4[Acquire edit lock]
  D --> UC5[Edit dental case]
  P --> UC4
  P --> UC6[Edit podiatry case]
  F --> UC7[Check finances]
  F --> UC8[Specialist payout]
  A --> UC9[Manage users / audit]
  S --> UC1
  S --> UC2
  S --> UC9
```

## UC1 Register patient
Receptionist creates a patient with name, DOB, contact info. System assigns `PAT-XXXX`.

## UC2 Book appointment
Receptionist picks patient, doctor, time. System blocks double booking for that doctor.

## UC3 Dispatch reminders
Receptionist clicks dispatch. Pending reminders are marked SENT (mock only).

## UC4 Acquire / release edit lock
Doctor opens a patient and acquires the lock. Others see read-only until release or expiry (15 min).

## UC5 Edit dental case
Dentist with lock updates patient/case notes and dental JSON fields.

## UC6 Edit podiatry case
Same as UC5 for podiatry fields. Cross-specialty notes stay hidden.

## UC7 Check finances
Finance opens patient summary: budget, estimate, actual, paid, outstanding.

## UC8 Specialist payout
Finance calculates pay from actuals using the specialty % (or fixed fee).

## UC9 Admin / audit
Admin activates users, checks audit log, changes lock lease or pay %.
