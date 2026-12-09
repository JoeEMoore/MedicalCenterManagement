export async function writeAuditLog(db, {
  actorUserId,
  entityType,
  entityId,
  action,
  details = null,
  reason = null,
}) {
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [actorUserId, entityType, String(entityId), action, details ? JSON.stringify(details) : null, reason]
  );
}
