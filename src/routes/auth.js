import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { badRequest, unauthorized } from '../utils/errors.js';

const router = Router();

router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) throw badRequest('username and password are required');

    const { rows } = await pool.query(
      `SELECT user_id, username, full_name, role, is_active, password_hash
       FROM users WHERE username = $1`,
      [username]
    );
    if (rows.length === 0 || !rows[0].is_active) throw unauthorized('Invalid credentials');
    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) throw unauthorized('Invalid credentials');

    const user = rows[0];
    const token = signToken(user);
    await writeAuditLog(pool, {
      actorUserId: user.user_id,
      entityType: 'USER',
      entityId: user.username,
      action: 'LOGIN',
    });

    res.json({
      token,
      user: {
        userId: user.user_id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'USER',
      entityId: req.user.username,
      action: 'LOGOUT',
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
