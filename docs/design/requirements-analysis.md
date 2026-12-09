# Requirements

Medical center app for patients, two specialties (dentistry + podiatry), appointments, money tracking, and edit locks.

## Users

| Role | Can do |
|---|---|
| Receptionist | Register patients, book appointments, send mock reminders |
| Dentist | Own specialty cases/notes, edit with lock |
| Podiatrist | Own specialty cases/notes, edit with lock |
| Finance | Budgets, invoices, payments, specialist pay % |
| System admin | Users, settings, audit log |

## Main needs

1. Patients with unique codes (`PAT-0001`)
2. One patient can have cases in more than one specialty
3. Specialty notes stored as JSON on the clinical record
4. Appointments with mock reminders
5. Budget / estimate / actual / paid / outstanding
6. Specialist pay from actuals (default 60%)
7. Only one person edits a patient at a time (lock + token)
8. Roles block screens they should not use
9. Audit log that cannot be changed later

## Business rules (short)

- Patient code never changes
- Case specialty must match the doctor specialty
- No overlapping live appointments for the same doctor
- Writes need an active lock held by that user
- Others may still view while locked
- Finance approval before specialist payout
- Actual vs estimate needs a reason when they differ

## Demo numbers (John Smith)

Budget 500, estimate 340, actual 300, paid 250, outstanding 50.  
Payouts: 108 and 72 at 60%.
