import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

const seedPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db/seed.sql');

export async function seedDatabase() {
  const existing = await pool.query("SELECT 1 FROM patients WHERE patient_code = 'PAT-0001'");
  if (existing.rows.length > 0) {
    console.log('[seed] Seed data already present; skipping.');
    return;
  }
  const sql = await fs.readFile(seedPath, 'utf8');
  await pool.query(sql);
  console.log('[seed] Applied db/seed.sql (John Smith PAT-0001 / DEN-001 / POD-001).');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
