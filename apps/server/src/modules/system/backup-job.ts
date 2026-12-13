import type { Config } from '../../config';
import type { Sqlite } from '../../db/client';

/** Owned by the "system" module: nightly snapshots + pruning. Returns a function that stops the job. */
export function startBackupJob(_sqlite: Sqlite, _config: Config): () => void {
  return () => {};
}
