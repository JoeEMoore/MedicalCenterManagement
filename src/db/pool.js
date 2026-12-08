import pg from 'pg';
import { config } from '../config.js';

const { Pool, types } = pg;
types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));

export const pool = new Pool({ connectionString: config.databaseUrl });

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  await pool.end();
}
