import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Sqlite } from '../db/client';

/** Consistent point-in-time copy of a live database (safe while the app is serving requests). */
export function snapshotDatabase(sqlite: Sqlite, destination: string): void {
  mkdirSync(dirname(destination), { recursive: true });
  if (existsSync(destination)) rmSync(destination);
  sqlite.exec(`VACUUM INTO '${destination.replace(/'/g, "''")}'`);
}

/** Keep only the newest `keep` files whose name starts with `prefix`. */
export function pruneBackups(dir: string, prefix: string, keep: number): string[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.db'))
    .sort()
    .reverse();
  const doomed = files.slice(keep);
  for (const f of doomed) rmSync(join(dir, f));
  return doomed;
}
