import { config } from '../config.js';
import { pool, withTransaction } from '../db/pool.js';
import { writeAuditLog } from '../utils/audit.js';
import { conflict, lockedError, notFound } from '../utils/errors.js';

export async function getConfiguredLeaseMinutes(db = pool) {
  const { rows } = await db.query(
    "SELECT setting_value FROM system_settings WHERE setting_key = 'record_lock_lease_minutes'"
  );
  if (rows.length > 0) {
    const val = Number(rows[0].setting_value);
    if (Number.isFinite(val) && val >= 1 && val <= 240) {
      return val;
    }
  }
  return config.defaultLockLeaseMinutes;
}

export async function expireStaleLocksForPatient(client, patientId) {
  const expired = await client.query(
    `UPDATE record_locks
     SET status = 'EXPIRED', released_at = now()
     WHERE patient_id = $1 AND status = 'ACTIVE' AND expires_at <= now()
     RETURNING lock_id, locked_by_user_id, lock_token, expires_at`,
    [patientId]
  );

  for (const row of expired.rows) {
    await writeAuditLog(client, {
      actorUserId: row.locked_by_user_id,
      entityType: 'RECORD_LOCK',
      entityId: row.lock_id,
      action: 'LOCK_EXPIRE',
      previousValue: { status: 'ACTIVE', expires_at: row.expires_at },
      newValue: { status: 'EXPIRED' },
      reason: 'Lease expired automatically',
    });
  }
  return expired.rows;
}

export async function getPatientActiveLockStatus(patientId, db = pool) {
  const { rows } = await db.query(
    `SELECT rl.lock_id, rl.patient_id, rl.locked_by_user_id, rl.locked_at, rl.expires_at, rl.status,
            u.full_name AS locked_by_name, u.username AS locked_by_username, u.role_code AS locked_by_role
     FROM record_locks rl
     JOIN users u ON u.user_id = rl.locked_by_user_id
     WHERE rl.patient_id = $1 AND rl.status = 'ACTIVE' AND rl.expires_at > now()
     LIMIT 1`,
    [patientId]
  );

  if (rows.length === 0) {
    return {
      isLocked: false,
      readOnlyAllowed: true,
      activeLock: null,
    };
  }

  const row = rows[0];
  return {
    isLocked: true,
    readOnlyAllowed: true,
    activeLock: {
      lockId: Number(row.lock_id),
      patientId: Number(row.patient_id),
      lockedByUserId: Number(row.locked_by_user_id),
      lockedByName: row.locked_by_name,
      lockedByUsername: row.locked_by_username,
      lockedByRole: row.locked_by_role,
      lockedAt: row.locked_at,
      expiresAt: row.expires_at,
      status: row.status,
    },
  };
}

export async function acquirePatientLock({ patientId, userId, leaseMinutesOverride = null, ipAddress = null }) {
  return withTransaction(async (client) => {
    const pat = await client.query('SELECT patient_id, patient_code FROM patients WHERE patient_id = $1', [patientId]);
    if (pat.rows.length === 0) {
      throw notFound(`Patient ${patientId} not found`);
    }

    await expireStaleLocksForPatient(client, patientId);

    const existingRes = await client.query(
      `SELECT rl.lock_id, rl.locked_by_user_id, rl.lock_token, rl.locked_at, rl.expires_at,
              u.full_name AS locked_by_name, u.role_code AS locked_by_role
       FROM record_locks rl
       JOIN users u ON u.user_id = rl.locked_by_user_id
       WHERE rl.patient_id = $1 AND rl.status = 'ACTIVE'`,
      [patientId]
    );

    const leaseMinutes = leaseMinutesOverride || (await getConfiguredLeaseMinutes(client));

    if (existingRes.rows.length > 0) {
      const active = existingRes.rows[0];
      if (Number(active.locked_by_user_id) === Number(userId)) {
        // Renew caller's own active lock
        const renewed = await client.query(
          `UPDATE record_locks
           SET expires_at = now() + make_interval(mins => $2)
           WHERE lock_id = $1
           RETURNING lock_id, patient_id, locked_by_user_id, lock_token, locked_at, expires_at, status`,
          [active.lock_id, leaseMinutes]
        );
        const lock = renewed.rows[0];
        await writeAuditLog(client, {
          actorUserId: userId,
          entityType: 'RECORD_LOCK',
          entityId: lock.lock_id,
          action: 'LOCK_RENEW',
          newValue: { patient_id: patientId, expires_at: lock.expires_at },
          ipAddress,
        });
        return { lock, renewed: true };
      }

      throw lockedError(
        `This patient's record is currently being edited by ${active.locked_by_name} until ${new Date(active.expires_at).toISOString()}. You have read-only access; please wait until the record becomes available or request access.`,
        {
          patientId: Number(patientId),
          patientCode: pat.rows[0].patient_code,
          lockedByUserId: Number(active.locked_by_user_id),
          lockedByName: active.locked_by_name,
          lockedByRole: active.locked_by_role,
          lockedAt: active.locked_at,
          expiresAt: active.expires_at,
          readOnlyAllowed: true,
        },
        'RECORD_LOCKED'
      );
    }

    try {
      const inserted = await client.query(
        `INSERT INTO record_locks (patient_id, locked_by_user_id, expires_at)
         VALUES ($1, $2, now() + make_interval(mins => $3))
         RETURNING lock_id, patient_id, locked_by_user_id, lock_token, locked_at, expires_at, status`,
        [patientId, userId, leaseMinutes]
      );
      const lock = inserted.rows[0];

      // Mark any waiting lock requests by this user as FULFILLED
      await client.query(
        `UPDATE record_lock_requests
         SET status = 'FULFILLED'
         WHERE patient_id = $1 AND requested_by_user_id = $2 AND status = 'WAITING'`,
        [patientId, userId]
      );

      await writeAuditLog(client, {
        actorUserId: userId,
        entityType: 'RECORD_LOCK',
        entityId: lock.lock_id,
        action: 'LOCK_ACQUIRE',
        newValue: {
          patient_id: Number(patientId),
          patient_code: pat.rows[0].patient_code,
          expires_at: lock.expires_at,
        },
        ipAddress,
      });

      return { lock, renewed: false };
    } catch (err) {
      // Handle race condition where two concurrent transactions tried to insert simultaneously
      if (err.code === '23505') {
        const racer = await client.query(
          `SELECT rl.locked_by_user_id, rl.locked_at, rl.expires_at, u.full_name AS locked_by_name
           FROM record_locks rl
           JOIN users u ON u.user_id = rl.locked_by_user_id
           WHERE rl.patient_id = $1 AND rl.status = 'ACTIVE'`,
          [patientId]
        );
        const holder = racer.rows[0];
        throw lockedError(
          `This patient's record is currently being edited by ${holder?.locked_by_name || 'another user'}. You have read-only access; please wait until the record becomes available or request access.`,
          {
            patientId: Number(patientId),
            lockedByUserId: holder ? Number(holder.locked_by_user_id) : null,
            lockedByName: holder?.locked_by_name || null,
            lockedAt: holder?.locked_at || null,
            expiresAt: holder?.expires_at || null,
            readOnlyAllowed: true,
          },
          'RECORD_LOCKED'
        );
      }
      throw err;
    }
  });
}

export async function renewPatientLock({ patientId, userId, lockToken, leaseMinutesOverride = null, ipAddress = null }) {
  if (!lockToken) {
    throw lockedError('lock_token is required to renew lock', { readOnlyAllowed: true }, 'LOCK_REQUIRED');
  }
  return withTransaction(async (client) => {
    await expireStaleLocksForPatient(client, patientId);
    const leaseMinutes = leaseMinutesOverride || (await getConfiguredLeaseMinutes(client));

    const { rows } = await client.query(
      `UPDATE record_locks
       SET expires_at = now() + make_interval(mins => $4)
       WHERE patient_id = $1 AND locked_by_user_id = $2 AND lock_token = $3 AND status = 'ACTIVE' AND expires_at > now()
       RETURNING lock_id, patient_id, locked_by_user_id, lock_token, locked_at, expires_at, status`,
      [patientId, userId, lockToken, leaseMinutes]
    );

    if (rows.length === 0) {
      throw lockedError(
        'Cannot renew lock: lock is missing, expired, released, or held by another user.',
        { readOnlyAllowed: true },
        'INVALID_LOCK_TOKEN'
      );
    }

    await writeAuditLog(client, {
      actorUserId: userId,
      entityType: 'RECORD_LOCK',
      entityId: rows[0].lock_id,
      action: 'LOCK_RENEW',
      newValue: { patient_id: Number(patientId), expires_at: rows[0].expires_at },
      ipAddress,
    });

    return rows[0];
  });
}

export async function releasePatientLock({ patientId, userId, lockToken, ipAddress = null }) {
  return withTransaction(async (client) => {
    const params = [patientId, userId];
    let tokenClause = '';
    if (lockToken) {
      params.push(lockToken);
      tokenClause = 'AND lock_token = $3';
    }

    const { rows } = await client.query(
      `UPDATE record_locks
       SET status = 'RELEASED', released_at = now()
       WHERE patient_id = $1 AND locked_by_user_id = $2 AND status = 'ACTIVE' ${tokenClause}
       RETURNING lock_id, patient_id, locked_by_user_id, locked_at, released_at, status`,
      params
    );

    if (rows.length === 0) {
      throw conflict('No matching active edit lock held by your session for this patient.', null, 'LOCK_NOT_HELD');
    }

    await writeAuditLog(client, {
      actorUserId: userId,
      entityType: 'RECORD_LOCK',
      entityId: rows[0].lock_id,
      action: 'LOCK_RELEASE',
      previousValue: { status: 'ACTIVE' },
      newValue: { status: 'RELEASED', released_at: rows[0].released_at },
      ipAddress,
    });

    return rows[0];
  });
}

export async function overridePatientLock({ patientId, adminUserId, reason, ipAddress = null }) {
  if (!reason || reason.trim().length < 5) {
    throw lockedError('An explicit override reason (at least 5 characters) is required.', null, 'OVERRIDE_REASON_REQUIRED');
  }
  return withTransaction(async (client) => {
    await expireStaleLocksForPatient(client, patientId);

    const { rows } = await client.query(
      `UPDATE record_locks
       SET status = 'OVERRIDDEN',
           released_at = now(),
           overridden_by_user_id = $2,
           override_reason = $3
       WHERE patient_id = $1 AND status = 'ACTIVE'
       RETURNING lock_id, patient_id, locked_by_user_id, status, released_at, override_reason`,
      [patientId, adminUserId, reason.trim()]
    );

    if (rows.length === 0) {
      throw notFound('No active lock exists on this patient record to override.');
    }

    await writeAuditLog(client, {
      actorUserId: adminUserId,
      entityType: 'RECORD_LOCK',
      entityId: rows[0].lock_id,
      action: 'LOCK_OVERRIDE',
      previousValue: { status: 'ACTIVE', locked_by_user_id: rows[0].locked_by_user_id },
      newValue: { status: 'OVERRIDDEN', overridden_by_user_id: adminUserId },
      reason: reason.trim(),
      ipAddress,
    });

    return rows[0];
  });
}

export async function createLockRequest({ patientId, userId, note = null }) {
  return withTransaction(async (client) => {
    await expireStaleLocksForPatient(client, patientId);

    const active = await client.query(
      "SELECT lock_id, locked_by_user_id FROM record_locks WHERE patient_id = $1 AND status = 'ACTIVE'",
      [patientId]
    );
    if (active.rows.length === 0) {
      throw conflict('Record is not currently locked; you can acquire the edit lock directly.');
    }
    if (Number(active.rows[0].locked_by_user_id) === Number(userId)) {
      throw conflict('You already hold the active edit lock for this patient.');
    }

    const existingReq = await client.query(
      `SELECT request_id, status, requested_at
       FROM record_lock_requests
       WHERE lock_id = $1 AND requested_by_user_id = $2 AND status = 'WAITING'`,
      [active.rows[0].lock_id, userId]
    );
    if (existingReq.rows.length > 0) {
      return existingReq.rows[0];
    }

    const { rows } = await client.query(
      `INSERT INTO record_lock_requests (lock_id, patient_id, requested_by_user_id, note)
       VALUES ($1, $2, $3, $4)
       RETURNING request_id, lock_id, patient_id, requested_by_user_id, requested_at, status, note`,
      [active.rows[0].lock_id, patientId, userId, note]
    );
    return rows[0];
  });
}

export async function assertValidActiveLock(client, { patientId, userId, lockToken }) {
  await expireStaleLocksForPatient(client, patientId);

  const { rows } = await client.query(
    `SELECT rl.lock_id, rl.locked_by_user_id, rl.lock_token, rl.locked_at, rl.expires_at,
            u.full_name AS locked_by_name, u.role_code AS locked_by_role
     FROM record_locks rl
     JOIN users u ON u.user_id = rl.locked_by_user_id
     WHERE rl.patient_id = $1 AND rl.status = 'ACTIVE'`,
    [patientId]
  );

  if (rows.length === 0) {
    throw lockedError(
      'An active edit lock is required to modify this patient record. Acquire the lock first.',
      { patientId: Number(patientId), readOnlyAllowed: true },
      'LOCK_REQUIRED'
    );
  }

  const active = rows[0];
  if (Number(active.locked_by_user_id) !== Number(userId)) {
    throw lockedError(
      `This patient's record is currently being edited by ${active.locked_by_name} until ${new Date(active.expires_at).toISOString()}. You have read-only access; please wait until the record becomes available or request access.`,
      {
        patientId: Number(patientId),
        lockedByUserId: Number(active.locked_by_user_id),
        lockedByName: active.locked_by_name,
        lockedByRole: active.locked_by_role,
        lockedAt: active.locked_at,
        expiresAt: active.expires_at,
        readOnlyAllowed: true,
      },
      'RECORD_LOCKED'
    );
  }

  if (!lockToken || active.lock_token !== lockToken) {
    throw lockedError(
      'Missing or stale lock_token. Please refresh or re-acquire your edit lock before saving.',
      { patientId: Number(patientId), readOnlyAllowed: true },
      'INVALID_LOCK_TOKEN'
    );
  }

  return active;
}
