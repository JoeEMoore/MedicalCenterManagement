import pg from 'pg';
import { config } from '../config.js';

const { Pool, types } = pg;

// Parse PostgreSQL BIGINT (OID 20) as JS integers so IDs and counts match Zod number schemas
types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));

export const pool = new Pool({
  connectionString: config.databaseUrl,
});

// Ensure numeric types come back as strings or numbers consistently; keep pg defaults
// and format/parse explicitly in domain services.
export async function query(text, params = []) {
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback error if connection dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  await pool.end();
}
