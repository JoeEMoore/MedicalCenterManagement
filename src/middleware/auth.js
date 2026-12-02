import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { unauthorized } from '../utils/errors.js';

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    let token = null;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.query?.token && typeof req.query.token === 'string') {
      token = req.query.token.trim();
    }

    if (!token) {
      throw unauthorized('Missing bearer token');
    }

    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw unauthorized('Invalid or expired session token');
    }

    if (payload.jti) {
      const revoked = await pool.query('SELECT 1 FROM revoked_tokens WHERE jti = $1', [payload.jti]);
      if (revoked.rows.length > 0) {
        throw unauthorized('Session token has been revoked');
      }
    }

    const { rows } = await pool.query(
      `SELECT u.user_id, u.username, u.email, u.full_name, u.role_code, u.is_active, u.token_version,
              s.specialist_id, s.specialty_id, s.is_active AS specialist_active,
              sp.code AS specialty_code, sp.name AS specialty_name
       FROM users u
       LEFT JOIN specialists s ON s.user_id = u.user_id
       LEFT JOIN specialties sp ON sp.specialty_id = s.specialty_id
       WHERE u.user_id = $1`,
      [payload.sub]
    );

    if (rows.length === 0) {
      throw unauthorized('User account no longer exists');
    }

    const user = rows[0];
    if (!user.is_active) {
      throw unauthorized('User account is deactivated');
    }

    if (Number(user.token_version) !== Number(payload.tv)) {
      throw unauthorized('Session invalidated; please log in again');
    }

    req.user = {
      userId: Number(user.user_id),
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      roleCode: user.role_code,
      specialistId: user.specialist_id ? Number(user.specialist_id) : null,
      specialtyId: user.specialty_id ? Number(user.specialty_id) : null,
      specialtyCode: user.specialty_code || null,
      specialtyName: user.specialty_name || null,
      jti: payload.jti || null,
      exp: payload.exp || null,
    };

    next();
  } catch (err) {
    next(err);
  }
}
