import 'dotenv/config';
import { Pool } from 'pg';
import { readEnvironment } from './env.js';
import { createApp } from './app.js';
import { PgStore } from './db/PgStore.js';
import { runMigrations } from './migrations.js';

async function start() {
  const env = readEnvironment();
  const pool = new Pool({ connectionString: env.DATABASE_URL, ssl: env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : undefined });
  await runMigrations(pool);
  const app = createApp(new PgStore(pool), {
    jwtSecret: env.JWT_SECRET,
    nodeEnv: env.NODE_ENV,
    frontendOrigin: env.FRONTEND_ORIGIN
  });
  const server = app.listen(env.PORT, '0.0.0.0', () => console.info(`Farm records API is listening on port ${env.PORT}`));
  const stop = () => server.close(() => { void pool.end(); });
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}

start().catch(() => {
  console.error('The service could not start. Check the server configuration.');
  process.exitCode = 1;
});
