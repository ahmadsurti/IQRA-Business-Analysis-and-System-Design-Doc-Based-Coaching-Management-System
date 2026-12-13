import { existsSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { todayIST } from '@iqra/shared';
import type { Config } from '../../config';
import type { Sqlite } from '../../db/client';
import { pruneBackups, snapshotDatabase } from '../../lib/backup';

export const DAILY_BACKUPS_KEPT = 14;
const CHECK_EVERY_MS = 30 * 60_000;

/** Where snapshots live: BACKUP_DIR, else a "backups" folder next to the database file. */
export const backupDirFor = (config: Config): string =>
  config.BACKUP_DIR ?? join(dirname(config.DATABASE_PATH), 'backups');

/**
 * Writes daily-<today>.db unless it already exists, then keeps only the newest 14 dailies.
 * Returns the new file, or null when today's snapshot was already there.
 */
export function ensureDailyBackup(sqlite: Sqlite, dir: string, today: string): string | null {
  const file = join(dir, `daily-${today}.db`);
  if (existsSync(file)) return null;
  // Write beside the final name and rename, so a crash mid-copy never leaves a half-written
  // file that would pass for today's backup.
  const partial = `${file}.partial`;
  snapshotDatabase(sqlite, partial);
  renameSync(partial, file);
  pruneBackups(dir, 'daily-', DAILY_BACKUPS_KEPT);
  return file;
}

const log = (level: 'info' | 'error', fields: Record<string, string>) =>
  (level === 'error' ? console.error : console.log)(JSON.stringify({ level, ...fields }));

/**
 * Takes the day's snapshot at startup and re-checks every 30 minutes, so the first check after
 * midnight IST (or the first boot of the day) writes it. A failure is logged and retried at the
 * next check; it never stops the server. Returns a function that stops the job.
 */
export function startBackupJob(
  sqlite: Sqlite,
  config: Config,
  opts: { now?: () => Date; intervalMs?: number } = {},
): () => void {
  const dir = backupDirFor(config);
  const now = opts.now ?? (() => new Date());

  const check = () => {
    try {
      const file = ensureDailyBackup(sqlite, dir, todayIST(now()));
      if (file) log('info', { msg: 'daily backup written', file });
    } catch (err) {
      log('error', {
        msg: 'daily backup failed',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  check();
  const timer = setInterval(check, opts.intervalMs ?? CHECK_EVERY_MS);
  timer.unref(); // a pending check must not keep the process alive
  return () => clearInterval(timer);
}
