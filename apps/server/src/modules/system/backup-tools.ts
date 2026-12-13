import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { Config } from '../../config';
import type { Sqlite } from '../../db/client';
import { MIGRATIONS_DIR } from '../../db/migrate';
import { snapshotDatabase } from '../../lib/backup';
import { backupDirFor } from './backup-job';

/**
 * Tables every IQRA database has had since its first migration. Deliberately not derived from
 * schema.ts: an older backup legitimately lacks tables added since, and boot migrates it forward.
 */
const REQUIRED_TABLES = ['__drizzle_migrations', 'institute', 'users', 'students', 'payments'];

const stamp = (now: Date) => now.toISOString().replace(/[:.]/g, '-');

/** `cli backup`: a snapshot at `out`, or manual-<timestamp>.db in the backup folder. Never overwrites. */
export function manualBackup(
  sqlite: Sqlite,
  config: Config,
  out?: string,
  now: Date = new Date(),
): string {
  const file = resolve(out ?? join(backupDirFor(config), `manual-${stamp(now)}.db`));
  if (existsSync(file)) throw new Error(`${file} already exists. Choose another name.`);
  snapshotDatabase(sqlite, file);
  return file;
}

/** Throws a readable error unless `file` is an intact IQRA database this version can run. */
export function checkBackupFile(file: string, label = file): void {
  let db: Database.Database | undefined;
  try {
    db = new Database(file, { fileMustExist: true });
    const integrity = db.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error(`the integrity check failed (${integrity})`);

    const tables = new Set(
      (
        db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
          name: string;
        }[]
      ).map((t) => t.name),
    );
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length > 0) throw new Error(`it has no ${missing.join(', ')} table`);

    const { applied } = db
      .prepare('SELECT count(*) AS applied FROM __drizzle_migrations')
      .get() as {
      applied: number;
    };
    if (applied > readMigrationFiles({ migrationsFolder: MIGRATIONS_DIR }).length) {
      throw new Error('it was made by a newer version of IQRA than this one');
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`${label} is not a usable IQRA backup: ${reason}`);
  } finally {
    db?.close();
  }
}

/**
 * `cli restore`: replaces the database file at `dbPath` with `backupFile`. The server MUST be
 * stopped. The backup is copied next to the database and checked there (the original is never
 * opened), the current database is saved as pre-restore-<timestamp>.db in `backupDir`, and only
 * then is the copy moved into place. If anything fails, the current database is left as it was.
 */
export function restoreDatabase(opts: {
  backupFile: string;
  dbPath: string;
  backupDir: string;
  now?: Date;
}): { preRestore: string | null } {
  const { backupFile, dbPath, backupDir } = opts;
  if (!existsSync(backupFile)) throw new Error(`No such file: ${backupFile}`);

  mkdirSync(dirname(dbPath), { recursive: true });
  const staged = `${dbPath}.restoring`;
  try {
    copyFileSync(backupFile, staged);
    checkBackupFile(staged, backupFile);

    let preRestore: string | null = null;
    if (existsSync(dbPath)) {
      preRestore = join(backupDir, `pre-restore-${stamp(opts.now ?? new Date())}.db`);
      try {
        const current = new Database(dbPath, { fileMustExist: true });
        try {
          snapshotDatabase(current, preRestore);
        } finally {
          current.close();
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Cannot save the current database first (${reason}). Nothing was changed. ` +
            `If it is damaged, move ${basename(dbPath)}* out of the way by hand and run restore again.`,
        );
      }
    }

    // Leftovers of the old database would be replayed onto the restored one.
    rmSync(`${dbPath}-wal`, { force: true });
    rmSync(`${dbPath}-shm`, { force: true });
    renameSync(staged, dbPath);
    return { preRestore };
  } finally {
    rmSync(staged, { force: true });
  }
}
