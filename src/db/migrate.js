import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

const schemaPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../db/schema.sql');

export async function runMigrations() {
  const sql = await fs.readFile(schemaPath, 'utf8');
  await pool.query(sql);
  console.log('[migrate] Applied db/schema.sql');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[migrate] Failed:', err);
      process.exit(1);
    });
}
