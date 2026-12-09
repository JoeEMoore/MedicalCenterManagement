import { pool } from '../db/pool.js';
import { writeAuditLog } from '../utils/audit.js';
import { forbidden } from '../utils/errors.js';

export function requireRoles(...roles) {
  return async (req, _res, next) => {
    try {
      if (!req.user || !roles.includes(req.user.role)) {
        await writeAuditLog(pool, {
          actorUserId: req.user?.userId ?? null,
          entityType: 'ACCESS',
          entityId: req.path,
          action: 'ACCESS_DENIED',
          details: { required: roles, role: req.user?.role || null, method: req.method },
          reason: 'RBAC denial',
        });
        throw forbidden(`Role ${req.user?.role || 'anonymous'} cannot access this resource`);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Clinical write/read limited to matching specialty roles. */
export function specialtyRoleForCode(code) {
  if (code === 'DENTISTRY') return 'DENTIST';
  if (code === 'PODIATRY') return 'PODIATRIST';
  return 'OTHER_SPECIALIST';
}

export async function assertSpecialtyClinicalAccess(user, specialtyCode) {
  const needed = specialtyRoleForCode(specialtyCode);
  if (user.role === 'SYSTEM_ADMIN') return;
  if (user.role !== needed) {
    await writeAuditLog(pool, {
      actorUserId: user.userId,
      entityType: 'CLINICAL',
      entityId: specialtyCode,
      action: 'ACCESS_DENIED',
      details: { role: user.role, specialty: specialtyCode },
      reason: 'Cross-specialty clinical isolation',
    });
    throw forbidden(`Role ${user.role} cannot access ${specialtyCode} clinical data`);
  }
}
