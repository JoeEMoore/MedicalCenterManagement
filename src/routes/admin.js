import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/audit-logs', requireRoles('SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'), async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const { rows } = await pool.query(
      `SELECT a.*, u.username AS actor_username, u.full_name AS actor_name
       FROM audit_logs a
       LEFT JOIN users u ON u.user_id = a.actor_user_id
       ORDER BY a.occurred_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ auditLogs: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/users', requireRoles('SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT user_id, username, email, full_name, role, is_active, created_at
       FROM users ORDER BY username`
    );
    res.json({ users: rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:userId/active', requireRoles('SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const userId = Number(req.params.userId);
    const { isActive } = req.body || {};
    const { rows } = await pool.query(
      `UPDATE users SET is_active = $2 WHERE user_id = $1
       RETURNING user_id, username, role, is_active`,
      [userId, Boolean(isActive)]
    );
    if (rows.length === 0) throw notFound('User not found');
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'USER',
      entityId: rows[0].username,
      action: 'UPDATE',
      details: { is_active: rows[0].is_active },
      reason: 'User activation change',
    });
    res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/specialties', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM specialties ORDER BY name');
    res.json({ specialties: rows });
  } catch (err) {
    next(err);
  }
});

export default router;
