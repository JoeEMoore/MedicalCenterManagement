import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { writeAuditLog } from '../utils/audit.js';
import { conflict, lockedError, notFound } from '../utils/errors.js';

export async function getLeaseMinutes(db = pool) {
  const { rows } = await db.query(
    `SELECT setting_value FROM system_settings WHERE setting_key = 'lock_lease_minutes'`
  );
  const n = Number(rows[0]?.setting_value);
  if (Number.isFinite(n) && n >= 1 && n <= 240) return n;
  return config.defaultLockLeaseMinutes;
}

export async function expireStaleLocks(client, patientId) {
  const expired = await client.query(
    `UPDATE record_locks
     SET status = 'EXPIRED', released_at = now()
     WHERE patient_id = $1 AND status = 'ACTIVE' AND expires_at <= now()
     RETURNING lock_id, locked_by_user_id`,
    [patientId]
  );
  for (const row of expired.rows) {
    await writeAuditLog(client, {
      actorUserId: row.locked_by_user_id,
      entityType: 'RECORD_LOCK',
      entityId: row.lock_id,
      action: 'LOCK_EXPIRE',
      reason: 'Lease expired',
    });
    await client.query(
      `UPDATE lock_access_requests SET status = 'FULFILLED'
       WHERE patient_id = $1 AND status = 'WAITING'`,
      [patientId]
    );
  }
}

export async function getActiveLock(patientId, db = pool) {
  await expireStaleLocks(db, patientId);
  const { rows } = await db.query(
    `SELECT rl.lock_id, rl.patient_id, rl.locked_by_user_id, rl.lock_token,
            rl.locked_at, rl.expires_at, rl.status,
            u.full_name AS locked_by_name, u.username AS locked_by_username
     FROM record_locks rl
     JOIN users u ON u.user_id = rl.locked_by_user_id
     WHERE rl.patient_id = $1 AND rl.status = 'ACTIVE' AND rl.expires_at > now()
     LIMIT 1`,
    [patientId]
  );
  return rows[0] || null;
}

export async function acquireLock({ patientId, userId, leaseMinutes = null }) {
  return withTransaction(async (client) => {
    const pat = await client.query('SELECT patient_id FROM patients WHERE patient_id = $1', [patientId]);
    if (pat.rows.length === 0) throw notFound(`Patient ${patientId} not found`);

    await expireStaleLocks(client, patientId);
    const minutes = leaseMinutes || (await getLeaseMinutes(client));

    const existing = await client.query(
      `SELECT lock_id, locked_by_user_id, lock_token, expires_at
       FROM record_locks WHERE patient_id = $1 AND status = 'ACTIVE'`,
      [patientId]
    );

    if (existing.rows.length > 0) {
      const active = existing.rows[0];
      if (Number(active.locked_by_user_id) === Number(userId)) {
        const renewed = await client.query(
          `UPDATE record_locks
           SET expires_at = now() + make_interval(mins => $2)
           WHERE lock_id = $1
           RETURNING lock_id, patient_id, locked_by_user_id, lock_token, locked_at, expires_at, status`,
          [active.lock_id, minutes]
        );
        await writeAuditLog(client, {
          actorUserId: userId,
          entityType: 'RECORD_LOCK',
          entityId: active.lock_id,
          action: 'LOCK_RENEW',
        });
        return { lock: renewed.rows[0], renewed: true };
      }

      const holder = await client.query(
        'SELECT full_name, username FROM users WHERE user_id = $1',
        [active.locked_by_user_id]
      );
      throw lockedError('Patient record is locked by another user', {
        lockedBy: holder.rows[0]?.full_name,
        expiresAt: active.expires_at,
        nextSteps: ['Wait until the lease expires or the holder releases the lock', 'Request access so the holder is notified'],
        readOnlyAllowed: true,
      });
    }

    const inserted = await client.query(
      `INSERT INTO record_locks (patient_id, locked_by_user_id, expires_at)
       VALUES ($1, $2, now() + make_interval(mins => $3))
       RETURNING lock_id, patient_id, locked_by_user_id, lock_token, locked_at, expires_at, status`,
      [patientId, userId, minutes]
    );
    await client.query(
      `UPDATE lock_access_requests SET status = 'FULFILLED'
       WHERE patient_id = $1 AND status = 'WAITING'`,
      [patientId]
    );
    await writeAuditLog(client, {
      actorUserId: userId,
      entityType: 'RECORD_LOCK',
      entityId: inserted.rows[0].lock_id,
      action: 'LOCK_ACQUIRE',
      details: { patient_id: patientId, lease_minutes: minutes },
    });
    return { lock: inserted.rows[0], renewed: false };
  });
}

export async function releaseLock({ patientId, userId, lockToken }) {
  return withTransaction(async (client) => {
    await expireStaleLocks(client, patientId);
    const { rows } = await client.query(
      `SELECT lock_id, locked_by_user_id, lock_token
       FROM record_locks WHERE patient_id = $1 AND status = 'ACTIVE'`,
      [patientId]
    );
    if (rows.length === 0) throw conflict('No active lock to release');
    const lock = rows[0];
    if (Number(lock.locked_by_user_id) !== Number(userId) || lock.lock_token !== lockToken) {
      throw lockedError('Only the lock holder can release with a valid lock token');
    }
    await client.query(
      `UPDATE record_locks SET status = 'RELEASED', released_at = now() WHERE lock_id = $1`,
      [lock.lock_id]
    );
    await writeAuditLog(client, {
      actorUserId: userId,
      entityType: 'RECORD_LOCK',
      entityId: lock.lock_id,
      action: 'LOCK_RELEASE',
    });
    return { released: true };
  });
}

export async function requestAccess({ patientId, userId, note }) {
  const active = await getActiveLock(patientId);
  if (!active) throw conflict('Record is not locked; acquire the lock instead');
  if (Number(active.locked_by_user_id) === Number(userId)) {
    throw conflict('You already hold the lock');
  }
  const { rows } = await pool.query(
    `INSERT INTO lock_access_requests (patient_id, requested_by_user_id, note)
     VALUES ($1, $2, $3) RETURNING *`,
    [patientId, userId, note || 'Please release when convenient']
  );
  await writeAuditLog(pool, {
    actorUserId: userId,
    entityType: 'RECORD_LOCK',
    entityId: active.lock_id,
    action: 'LOCK_REQUEST',
    details: { request_id: rows[0].request_id },
    reason: note || 'Access requested',
  });
  return {
    request: rows[0],
    message: `Access requested. Wait until ${active.expires_at} or until ${active.locked_by_name} releases the lock. Read-only viewing remains allowed.`,
  };
}

export async function requireLockToken(patientId, userId, lockToken) {
  if (!lockToken) {
    throw lockedError('X-Lock-Token header required to edit this patient', {
      nextSteps: ['Acquire edit lock first'],
      readOnlyAllowed: true,
    });
  }
  const active = await getActiveLock(patientId);
  if (!active) throw lockedError('No active lock; acquire a lock before editing');
  if (Number(active.locked_by_user_id) !== Number(userId) || active.lock_token !== lockToken) {
    throw lockedError('Invalid lock token for this patient', {
      lockedBy: active.locked_by_name,
      expiresAt: active.expires_at,
      nextSteps: ['Wait for release/expiry', 'Request access'],
      readOnlyAllowed: true,
    });
  }
  return active;
}
