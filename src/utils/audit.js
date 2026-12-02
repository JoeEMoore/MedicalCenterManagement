import { pool } from '../db/pool.js';

export async function writeAuditLog(db, entry) {
  const executor = db || pool;
  const {
    actorUserId = null,
    entityType,
    entityId,
    action,
    previousValue = null,
    newValue = null,
    reason = null,
    ipAddress = null,
  } = entry;

  await executor.query(
    `INSERT INTO audit_logs (
       actor_user_id, entity_type, entity_id, action,
       previous_value, new_value, reason, ip_address
     ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)`,
    [
      actorUserId,
      entityType,
      String(entityId),
      action,
      previousValue !== null ? JSON.stringify(previousValue) : null,
      newValue !== null ? JSON.stringify(newValue) : null,
      reason,
      ipAddress,
    ]
  );
}
