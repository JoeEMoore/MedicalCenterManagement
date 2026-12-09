# Test Evidence

**Date:** 2026-12-09 (Europe/Paris)  
**Command:** `npm test`  
**Environment:** Node.js 22, PostgreSQL 16 (`mcms_test`), `db/schema.sql` + `db/seed.sql`

---

## Suites

| Suite | File | Tests | Result |
|---|---|---|---|
| Finance | `tests/financial.test.js` | 6 | Pass |
| Locks | `tests/locks.test.js` | 3 | Pass |
| RBAC | `tests/rbac.test.js` | 7 | Pass |
| Triggers | `tests/triggers.test.js` | 6 | Pass |
| **Total** | | **22** | **22 pass / 0 fail** |

Highlights: Appendix E (incl. invoiced €300 / outstanding €50), finance-approval gate + 60% payout, variance reason, case/period report, lock request + optimistic version, specialist appointment overlap `409`, and DB triggers (audit append-only, immutable `patient_code`, case/specialty match, `completed_date` / `released_at` stamps, specialist double-booking).

```text
# tests 22
# suites 4
# pass 22
# fail 0
```
