import { config } from './config.js';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { closePool } from './db/pool.js';

const app = createApp();

async function start() {
  await runMigrations();
  const server = app.listen(config.port, () => {
    console.log(`[server] Medical Center Management System listening on http://localhost:${config.port}`);
  });

  const shutdown = async () => {
    console.log('[server] Shutting down gracefully...');
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
