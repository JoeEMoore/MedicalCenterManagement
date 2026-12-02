import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';

export async function resetDatabase({ seed = true } = {}) {
  await pool.query(`
    DROP SCHEMA IF EXISTS public CASCADE;
    CREATE SCHEMA public;
    GRANT ALL ON SCHEMA public TO PUBLIC;
  `);
  await runMigrations();
  if (seed) {
    await seedDatabase();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  resetDatabase({ seed: true })
    .then(() => {
      console.log('[reset] Database reset and seeded.');
      return pool.end();
    })
    .catch((err) => {
      console.error('[reset] Failed:', err);
      process.exit(1);
    });
}
