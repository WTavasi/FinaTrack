import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { readSecret } from '../common/config/secrets';
import { JsonLogger } from '../common/logging/json-logger';

// ADR-0024: applies prisma/migrations/*.sql in name order, once each, as `migrator`, whose
// session role is the NOLOGIN schema owner. A migration that was applied and later edited
// stops the run: migrations are never changed after they ship, only added.
// Run by the one-shot `migrate` service in infra/docker-compose.yml.

const MIGRATIONS_DIR = join(__dirname, '../../prisma/migrations');
const LOCK_ID = 7_431_001; // pg_advisory_lock key: one migrator at a time

async function main(): Promise<void> {
  const logger = new JsonLogger('migrate');
  const client = new Client({
    host: process.env.DATABASE_HOST,
    database: process.env.DATABASE_NAME ?? 'finatrack',
    user: process.env.DATABASE_USER ?? 'migrator',
    password: readSecret('migrator_db_password'),
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const role = await client.query<{ current_user: string }>('SELECT current_user');
    if (role.rows[0]?.current_user !== 'finatrack_owner') {
      throw new Error('migrator must run as finatrack_owner (ALTER ROLE migrator SET role)');
    }
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS meta.schema_migrations (
      name text PRIMARY KEY, body text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);

    const applied = new Map(
      (await client.query<{ name: string; body: string }>('SELECT name, body FROM meta.schema_migrations')).rows.map(
        (r) => [r.name, r.body],
      ),
    );
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();

    for (const name of files) {
      const body = readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
      const previous = applied.get(name);
      if (previous !== undefined) {
        if (previous !== body) throw new Error(`migration ${name} was changed after it was applied`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(body);
        await client.query('INSERT INTO meta.schema_migrations (name, body) VALUES ($1, $2)', [name, body]);
        await client.query('COMMIT');
        logger.event('info', 'migration_applied', { migration: name });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    logger.event('info', 'migrations_up_to_date', { count: files.length });
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  // Error text from Postgres can contain SQL but never secrets; still keep it short.
  new JsonLogger('migrate').event('error', 'migration_failed', {
    error: error instanceof Error ? error.message.slice(0, 300) : 'unknown',
  });
  process.exit(1);
});
