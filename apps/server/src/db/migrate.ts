import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { snapshotDatabase } from '../lib/backup';
import type { Db, Sqlite } from './client';

// Next to this file in dev (src/db/migrations); copied next to the bundle in production (dist/migrations).
export const MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url));

/**
 * Applies pending migrations. If the database already holds data and a migration is about to
 * run, takes a snapshot first so a bad migration is always recoverable.
 */
export function runMigrations(db: Db, sqlite: Sqlite, opts: { backupDir?: string } = {}): number {
  const files = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR });
  const hasTable = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'")
    .get();
  const applied = hasTable
    ? (sqlite.prepare('SELECT count(*) AS c FROM __drizzle_migrations').get() as { c: number }).c
    : 0;
  const pending = files.length - applied;
  if (pending > 0 && applied > 0 && opts.backupDir) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    snapshotDatabase(sqlite, join(opts.backupDir, `pre-migrate-${stamp}.db`));
  }
  if (pending > 0) migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return pending;
}
