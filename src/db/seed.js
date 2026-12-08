import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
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

  // Materialize the seeded dental attachment file on disk
  await fs.mkdir(config.uploadDir, { recursive: true });
  await fs.writeFile(
    path.join(config.uploadDir, 'seed-den-001-bitewing.txt'),
    'SYNTHETIC dental bitewing note for DEN-001 / PAT-0001 (teeth 16, 17). Illustrative only.\n'
  );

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
