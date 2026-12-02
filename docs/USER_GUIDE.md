# Medical Center Management System — User Guide

## 1. Signing In & Demo Role Switching
1. Navigate to [http://localhost:3000](http://localhost:3000).
2. Sign in with any seeded username (password `DemoPass123!`) or click one of the **Quick Demo Role** cards on the login screen (`receptionist`, `dr.brown`, `dr.wilson`, `dr.garcia`, `finance`, `sysadmin`).
3. Use **Switch User / Sign Out** in the bottom-left sidebar to switch between roles and verify cross-role isolation or concurrent-edit locks.

---

## 2. Concurrent-Edit Record Lock Workflow (Appendix G)

All patient profiles open in **Read-Only Mode** by default to prevent accidental concurrent edits.

1. **Acquire Edit Lock**: Click **Acquire Edit Lock (15 min)** on the patient banner. The banner turns green, your session stores the active `lock_token`, and a 4-minute heartbeat keeps the lease alive while editing.
2. **In-Use Banner for Other Users**: If another staff member opens the same patient while you hold the lock, they see an amber **"Record Locked by \<Name\> (Read-Only Access Active)"** banner showing the lease expiry timestamp. They can still inspect allowed information (read-only) and click **Request Access** to join the waiting queue.
3. **Release Lock**: Click **Release Lock** when finished so queued clinicians can acquire the lock immediately.
4. **Automatic Timeout**: If a clinician closes their browser without releasing, the 15-minute lease expires automatically and the next clinician can acquire the lock seamlessly.
5. **Emergency Override (`SYSTEM_ADMIN`)**: A System Administrator sees **Force Override Lock**, which requires entering a mandatory audit reason (logged permanently in `audit_logs`).

---

## 3. Role Workflows

### Administrator / Receptionist (`receptionist`)
- **Patients**: Register new patients (`PAT-XXXX`), search by name/code/email/phone, acquire lock to update demographics or general medical notes.
- **Appointments**: Check specialist/room availability, schedule appointments (DB prevents double-booking specialists or rooms), reschedule/cancel, and trigger **Mock Reminders** (`EMAIL` / `SMS`).
- **Clinical & Financial Boundaries**: Cannot view specialty clinical observations/diagrams/attachments, cannot issue invoices, and cannot view system audit logs.

### Dentist (`dr.brown`) & Podiatrist (`dr.wilson`)
- **Specialty Cases**: Open a patient, acquire the edit lock, and click **New Dentistry/Podiatry Case** (or select an existing case in your specialty).
- **Dental Documentation**: Click teeth on the **FDI Odontogram** (`11–48`), specify treatment type, radiograph findings, and periodontal notes.
- **Podiatry Documentation**: Select affected area (`RIGHT_FOOT`, `LEFT_FOOT`, `BILATERAL`, `ANKLE`), click anatomical zones on the **Foot Diagram**, and record gait, pressure distribution, mobility, skin, and nail assessments.
- **Estimates vs. Actuals**: Propose treatment plans with estimated cost (over-budget warnings trigger automatically if exceeding approved budget) and record delivered actual costs (requiring a variance reason if different from estimate).
- **Cross-Specialty Isolation**: When Dr. Brown inspects John Smith (`PAT-0001`), he has full access to `DEN-001` and its dental X-ray, while `POD-001` displays metadata & financials only.

### Other Specialist (`dr.garcia` — Dermatology)
- Uses the **Dynamic JSON Schema Form** generated from `specialties.clinical_template_schema`, validated on both client and server.

### Finance / Accountant (`finance`)
- **Budgets**: Allocate and approve patient-level or case-level budgets (`€500.00` for John Smith) and explicitly override over-budget treatment plans when justified.
- **Invoices & Payments**: Issue invoices, post `PAYMENT` / `REFUND` / `ADJUSTMENT` transactions (overpayments above invoice balance are blocked), and track `ISSUED` → `PARTIALLY_PAID` → `PAID`.
- **Case Audits (`AUD-XXX`)**: Audit `COMPLETED` or `SUBMITTED_FOR_AUDIT` cases by comparing estimated vs. actual costs. Approving a case transitions it to `AUDITED`.
- **Specialist Payments (`PAY-XXX`)**: Once a case is `AUDITED` with an `APPROVED` audit, click **Calculate Payout** to apply the active effective-dated `PaymentRule` (`60%` of actual cost, fixed fee per case, or fixed fee per procedure), then **Approve** and **Mark Paid** with a transfer reference.

### System Administrator (`sysadmin`)
- Manage staff accounts and roles (deactivating a user immediately revokes their active JWTs), inspect specialty JSON schemas, configure `record_lock_lease_minutes`, force-override locks, and inspect the immutable `audit_logs`.
