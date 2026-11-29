import 'dotenv/config';
import { Pool } from 'pg';
import { readEnvironment } from './env.js';
import { runMigrations } from './migrations.js';

const env = readEnvironment();
const pool = new Pool({ connectionString: env.DATABASE_URL });
try {
  await runMigrations(pool);
  console.info('Database is ready.');
} catch {
  console.error('The database could not be prepared. Check the database configuration.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
