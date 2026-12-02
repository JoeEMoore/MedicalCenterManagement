# Automated Test Evidence (`docs/TEST_EVIDENCE.md`)

**Test Date:** 2026-12-02 (UTC+1)  
**Environment:** Node.js `v20+` (`node --test --test-concurrency=1`), PostgreSQL `16.15` (`mcms_test` database with `btree_gist` and `pgcrypto` extensions, reset and reseeded via `resetDatabase({ seed: true })` before each suite).  
**Command Executed:**
```bash
npm test
```
*(Runs `NODE_ENV=test node --test --test-concurrency=1 tests/*.test.js`)*

---

## Summary of Test Suites

| Suite | File | Tests | Passed | Failed | Coverage Highlights |
|---|---|---|---|---|---|
| 1. Financial Calculations & Audits | `tests/financial.test.js` | 5 | 5 | 0 | John Smith Appendix E/F numbers (€500 budget, €340 est, €300 act, €200 rem, €250 paid, €50 out; €108 & €72 payouts), duplicate payout `409`, audit gate `422`, over-budget `422` gate + Finance `overrideBudget`, mandatory `varianceReason`, `FIXED_FEE_PER_PROCEDURE` calculation (`2 × €45 = €90`), invoice overpayment `400` + partial/full payment status |
| 2. Concurrent-Edit Locks & Scheduling | `tests/locks-and-scheduling.test.js` | 4 | 4 | 0 | DB-enforced single-writer lock (`423`), read-only `GET` allowed while locked, waiting `record_lock_requests`, optimistic `version` check (`409`), lock release & handoff, automatic expiry of stale 15-minute leases, `SYSTEM_ADMIN` override requiring reason (`400` / `200` + `LOCK_OVERRIDE` audit), PostgreSQL GiST `EXCLUDE` specialist & room conflict prevention (`409`), mock reminder dispatch |
| 3. RBAC & Audit Log Immutability | `tests/rbac.test.js` | 6 | 6 | 0 | `ADMIN_RECEPTIONIST` denials (`403` + `METADATA_ONLY`), `FINANCE_ACCOUNTANT` lock/clinical/appointment denials (`403`), cross-specialty isolation (`DENTIST` vs `PODIATRIST` clinical records & attachment download `403`), `OTHER_SPECIALIST` Ajv JSON schema rejection (`400`), `ACCESS_DENIED` persistence + DB trigger blocking `UPDATE`/`DELETE` on `audit_logs`, immediate JWT invalidation upon user deactivation (`401`) |
| **Total** | | **15** | **15** | **0** | **100% Pass** |

---

## Recorded Test Output

```text
> medical-center-management-system@1.0.0 test
> NODE_ENV=test node --test --test-concurrency=1 tests/*.test.js

TAP version 13
# [migrate] Applied 001_init_schema.sql
# [seed] Seeded John Smith scenario (PAT-0001, DEN-001, POD-001, €108 & €72 payments) and demo users.
# Subtest: Financial Calculations, Budget Overruns, Case Audits & Specialist Payments
    ok 1 - verifies John Smith (PAT-0001) consolidated financial summary matches Appendix E/F
    ok 2 - verifies seeded 60% specialist payments (€108 for Dr. Brown, €72 for Dr. Wilson)
    ok 3 - blocks duplicate specialist payment calculation on already paid/calculated audited case (409)
    ok 4 - enforces audit gate, variance explanation, budget overrun warning, and configurable payment rules
    ok 5 - enforces invoice overpayment rejection and updates invoice status on partial & full payment
    1..5
ok 1 - Financial Calculations, Budget Overruns, Case Audits & Specialist Payments
  ---
  duration_ms: 745.073411

# [migrate] Applied 001_init_schema.sql
# [seed] Seeded John Smith scenario (PAT-0001, DEN-001, POD-001, €108 & €72 payments) and demo users.
# Subtest: Concurrent-Edit Record Locks (15-min Lease, Read-Only, Override) & Appointment GiST Conflicts
    ok 1 - enforces single-writer lock, read-only access while locked, waiting requests, optimistic version check, and handoff
    ok 2 - auto-expires stale 15-minute leases and allows another clinician to take over
    ok 3 - requires mandatory reason for SYSTEM_ADMIN force override and logs OVERRIDE in audit_logs
    ok 4 - prevents overlapping specialist and room appointments at DB level (PostgreSQL GiST EXCLUDE -> 409)
    1..4
ok 2 - Concurrent-Edit Record Locks (15-min Lease, Read-Only, Override) & Appointment GiST Conflicts
  ---
  duration_ms: 691.212705

# [migrate] Applied 001_init_schema.sql
# [seed] Seeded John Smith scenario (PAT-0001, DEN-001, POD-001, €108 & €72 payments) and demo users.
# Subtest: RBAC Boundaries Across All 6 Roles & Immutable Audit Log
    ok 1 - denies ADMIN_RECEPTIONIST access to clinical records, invoices, audits, and system audit logs
    ok 2 - denies FINANCE_ACCOUNTANT from acquiring patient locks, modifying demographics, or scheduling appointments
    ok 3 - enforces cross-specialty isolation between DENTIST and PODIATRIST
    ok 4 - validates OTHER_SPECIALIST dynamic JSON schema and rejects invalid payloads
    ok 5 - logs ACCESS_DENIED events and enforces PostgreSQL append-only audit_logs immutability
    ok 6 - immediately invalidates existing JWT when SYSTEM_ADMIN deactivates a user
    1..6
ok 3 - RBAC Boundaries Across All 6 Roles & Immutable Audit Log
  ---
  duration_ms: 962.747951

1..3
# tests 15
# suites 3
# pass 15
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 2978.524033
```

---

## Frontend Build Verification

```text
> npm run build
✓ 1585 modules transformed.
dist/index.html                   0.47 kB │ gzip:  0.33 kB
dist/assets/index-DtPM0YWk.css   23.63 kB │ gzip:  4.81 kB
dist/assets/index-O2KJvJCX.js   271.46 kB │ gzip: 72.00 kB
✓ built in 1.49s
```
