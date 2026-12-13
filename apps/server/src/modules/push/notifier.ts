import type { Config } from '../../config';
import type { Db } from '../../db/client';
import { type Notifier, noopNotifier } from '../../lib/notifier';

/** Owned by the "push" module: returns the real Web Push notifier when VAPID keys are configured. */
export function createNotifier(_db: Db, _config: Config): Notifier {
  return noopNotifier;
}
