import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRoles } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, notFound } from '../utils/errors.js';

const router = Router();
router.use(requireAuth);

router.get('/audit-logs', requireRoles('SYSTEM_ADMIN', 'FINANCE_ACCOUNTANT'), async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const { rows } = await pool.query(
      `SELECT a.*, u.username AS actor_username, u.full_name AS actor_name
       FROM audit_logs a
       LEFT JOIN users u ON u.user_id = a.actor_user_id
       ORDER BY a.occurred_at DESC LIMIT $1`,
      [limit]
    );
    res.json({ auditLogs: rows });
  } catch (err) { next(err); }
});

router.get('/users', requireRoles('SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT user_id, username, email, full_name, role, is_active, created_at FROM users ORDER BY username`
    );
    res.json({ users: rows });
  } catch (err) { next(err); }
});

router.patch('/users/:userId/active', requireRoles('SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE users SET is_active = $2 WHERE user_id = $1
       RETURNING user_id, username, role, is_active`,
      [Number(req.params.userId), Boolean(req.body?.isActive)]
    );
    if (rows.length === 0) throw notFound('User not found');
    await writeAuditLog(pool, {
      actorUserId: req.user.userId, entityType: 'USER', entityId: rows[0].username, action: 'UPDATE',
      details: { is_active: rows[0].is_active },
    });
    res.json({ user: rows[0] });
  } catch (err) { next(err); }
});

router.get('/specialties', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM specialties ORDER BY name');
    res.json({ specialties: rows });
  } catch (err) { next(err); }
});

router.post('/specialties', requireRoles('SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const { code, name, departmentName, caseCodePrefix, paymentCalcType, ratePercent, fixedFeeAmount } = req.body || {};
    if (!code || !name || !departmentName || !caseCodePrefix) {
      throw badRequest('code, name, departmentName, caseCodePrefix required');
    }
    const { rows } = await pool.query(
      `INSERT INTO specialties (code, name, department_name, case_code_prefix, payment_calc_type, specialist_rate_percent, fixed_fee_amount)
       VALUES ($1,$2,$3,$4,COALESCE($5,'PERCENTAGE'),COALESCE($6,60),$7) RETURNING *`,
      [code.toUpperCase(), name, departmentName, caseCodePrefix.toUpperCase(), paymentCalcType || null, ratePercent ?? 60, fixedFeeAmount ?? null]
    );
    res.status(201).json({ specialty: rows[0] });
  } catch (err) { next(err); }
});

router.get('/settings', requireRoles('SYSTEM_ADMIN'), async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM system_settings ORDER BY setting_key');
    res.json({ settings: rows });
  } catch (err) { next(err); }
});

router.put('/settings/lock_lease_minutes', requireRoles('SYSTEM_ADMIN'), async (req, res, next) => {
  try {
    const minutes = Number(req.body?.value);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 240) throw badRequest('value must be 1–240');
    const { rows } = await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value, updated_at)
       VALUES ('lock_lease_minutes', $1, now())
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = now()
       RETURNING *`,
      [String(minutes)]
    );
    res.json({ setting: rows[0] });
  } catch (err) { next(err); }
});

export default router;
