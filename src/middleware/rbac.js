import { pool } from '../db/pool.js';
import { writeAuditLog } from '../utils/audit.js';
import { forbidden } from '../utils/errors.js';

export const ROLES = {
  ADMIN_RECEPTIONIST: 'ADMIN_RECEPTIONIST',
  DENTIST: 'DENTIST',
  PODIATRIST: 'PODIATRIST',
  OTHER_SPECIALIST: 'OTHER_SPECIALIST',
  FINANCE_ACCOUNTANT: 'FINANCE_ACCOUNTANT',
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
};

export const SPECIALIST_ROLES = [
  ROLES.DENTIST,
  ROLES.PODIATRIST,
  ROLES.OTHER_SPECIALIST,
];

export function isSpecialistRole(roleCode) {
  return SPECIALIST_ROLES.includes(roleCode);
}

export async function logAccessDenied(req, entityType, entityId, reason) {
  try {
    await writeAuditLog(pool, {
      actorUserId: req.user?.userId || null,
      entityType,
      entityId: entityId || 'N/A',
      action: 'ACCESS_DENIED',
      newValue: {
        method: req.method,
        path: req.originalUrl,
        roleCode: req.user?.roleCode || null,
      },
      reason,
      ipAddress: req.ip,
    });
  } catch {
    // Do not mask primary 403 error if audit insert fails
  }
}

export function requireRoles(...allowedRoles) {
  return async (req, _res, next) => {
    if (!req.user) {
      return next(forbidden('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.roleCode)) {
      const reason = `Role ${req.user.roleCode} is not permitted on ${req.method} ${req.originalUrl}`;
      await logAccessDenied(req, 'ROUTE', req.originalUrl, reason);
      return next(forbidden(reason));
    }
    return next();
  };
}
