# Test Evidence

**Date:** 2026-12-08 (Europe/Paris)  
**Command:** `npm test`  
**Environment:** Node.js 22, PostgreSQL 16 (`mcms_test`), `db/schema.sql` + `db/seed.sql`

---

## Suites

| Suite | File | Tests | Result |
|---|---|---|---|
| Finance | `tests/financial.test.js` | 5 | Pass |
| Locks | `tests/locks.test.js` | 3 | Pass |
| RBAC | `tests/rbac.test.js` | 6 | Pass |
| **Total** | | **14** | **14 pass / 0 fail** |

Coverage highlights:
- Appendix E: budget €500, est €340, actual €300, remaining €200, paid €250, outstanding €50
- Appendix F: PAY-001 €108, PAY-002 €72 at 60%; duplicate calc `409`; overpayment `400`; new case payout from `specialist_rate_percent`
- Single-writer lock `423`, read-only GET, lock token on PUT, release/handoff, lease expiry, renew
- Reception/finance denials, dentist↔podiatry isolation, specialty_data redaction, ACCESS_DENIED + append-only audit, inactive login

---

## Recorded output

```text
# tests 14
# suites 3
# pass 14
# fail 0
# duration_ms ~2140
```
