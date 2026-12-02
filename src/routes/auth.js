import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { authenticate } from '../middleware/auth.js';
import { writeAuditLog } from '../utils/audit.js';
import { unauthorized } from '../utils/errors.js';

const router = express.Router();

const loginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = loginSchema.parse(req.body);

    const { rows } = await pool.query(
      `SELECT u.user_id, u.username, u.email, u.full_name, u.password_hash,
              u.role_code, u.is_active, u.token_version,
              r.display_name AS role_name,
              s.specialist_id, s.specialty_id, s.professional_title,
              sp.code AS specialty_code, sp.name AS specialty_name
       FROM users u
       JOIN roles r ON r.role_code = u.role_code
       LEFT JOIN specialists s ON s.user_id = u.user_id
       LEFT JOIN specialties sp ON sp.specialty_id = s.specialty_id
       WHERE LOWER(u.username) = LOWER($1) OR LOWER(u.email) = LOWER($1)`,
      [username]
    );

    if (rows.length === 0) {
      throw unauthorized('Invalid username or password', 'INVALID_CREDENTIALS');
    }

    const user = rows[0];
    if (!user.is_active) {
      throw unauthorized('This user account is deactivated', 'ACCOUNT_DEACTIVATED');
    }

    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      throw unauthorized('Invalid username or password', 'INVALID_CREDENTIALS');
    }

    const jti = crypto.randomUUID();
    const token = jwt.sign(
      {
        sub: String(user.user_id),
        role: user.role_code,
        tv: Number(user.token_version),
        jti,
      },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn }
    );

    await writeAuditLog(pool, {
      actorUserId: user.user_id,
      entityType: 'USER',
      entityId: user.user_id,
      action: 'LOGIN',
      newValue: { username: user.username, role_code: user.role_code },
      ipAddress: req.ip,
    });

    res.json({
      token,
      user: {
        userId: Number(user.user_id),
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        roleCode: user.role_code,
        roleName: user.role_name,
        specialistId: user.specialist_id ? Number(user.specialist_id) : null,
        specialtyId: user.specialty_id ? Number(user.specialty_id) : null,
        specialtyCode: user.specialty_code || null,
        specialtyName: user.specialty_name || null,
        professionalTitle: user.professional_title || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    if (req.user.jti) {
      const expiresAt = req.user.exp
        ? new Date(req.user.exp * 1000)
        : new Date(Date.now() + 8 * 60 * 60 * 1000);
      await pool.query(
        `INSERT INTO revoked_tokens (jti, user_id, expires_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (jti) DO NOTHING`,
        [req.user.jti, req.user.userId, expiresAt]
      );
    }

    await writeAuditLog(pool, {
      actorUserId: req.user.userId,
      entityType: 'USER',
      entityId: req.user.userId,
      action: 'LOGOUT',
      ipAddress: req.ip,
    });

    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.user_id, u.username, u.email, u.full_name, u.role_code,
              r.display_name AS role_name,
              s.specialist_id, s.specialty_id, s.professional_title,
              sp.code AS specialty_code, sp.name AS specialty_name
       FROM users u
       JOIN roles r ON r.role_code = u.role_code
       LEFT JOIN specialists s ON s.user_id = u.user_id
       LEFT JOIN specialties sp ON sp.specialty_id = s.specialty_id
       WHERE u.user_id = $1`,
      [req.user.userId]
    );
    const u = rows[0];
    res.json({
      user: {
        userId: Number(u.user_id),
        username: u.username,
        email: u.email,
        fullName: u.full_name,
        roleCode: u.role_code,
        roleName: u.role_name,
        specialistId: u.specialist_id ? Number(u.specialist_id) : null,
        specialtyId: u.specialty_id ? Number(u.specialty_id) : null,
        specialtyCode: u.specialty_code || null,
        specialtyName: u.specialty_name || null,
        professionalTitle: u.professional_title || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
