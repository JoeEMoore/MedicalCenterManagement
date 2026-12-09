import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { unauthorized } from '../utils/errors.js';

export function signToken(user) {
  return jwt.sign(
    { sub: user.user_id, username: user.username, role: user.role },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw unauthorized('Missing bearer token');

    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw unauthorized('Invalid or expired token');
    }

    const { rows } = await pool.query(
      `SELECT user_id, username, full_name, role, is_active
       FROM users WHERE user_id = $1`,
      [payload.sub]
    );
    if (rows.length === 0 || !rows[0].is_active) {
      throw unauthorized('User inactive or not found');
    }

    req.user = {
      userId: rows[0].user_id,
      username: rows[0].username,
      fullName: rows[0].full_name,
      role: rows[0].role,
    };
    next();
  } catch (err) {
    next(err);
  }
}
