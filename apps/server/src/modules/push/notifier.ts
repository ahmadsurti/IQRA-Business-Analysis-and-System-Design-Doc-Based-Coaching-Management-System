import { and, eq, inArray, type SQL } from 'drizzle-orm';
import webpush from 'web-push';
import type { Config } from '../../config';
import type { Db } from '../../db/client';
import { pushSubscriptions, studentAccess, users } from '../../db/schema';
import { type Notifier, noopNotifier, type PushMessage } from '../../lib/notifier';

const TTL_SECONDS = 24 * 60 * 60;
const SEND_TIMEOUT_MS = 10_000;
const MAX_CONCURRENT_SENDS = 10;

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends one payload to one subscription. Rejects with a `statusCode` when the push service refuses it. */
export type PushSender = (target: PushTarget, payload: string) => Promise<unknown>;

export interface Vapid {
  subject: string;
  publicKey: string;
  privateKey: string;
}

/** Push is on only when both keys are set; one key alone could never send. */
export function vapidFrom(config: Config): Vapid | null {
  const publicKey = config.VAPID_PUBLIC_KEY;
  const privateKey = config.VAPID_PRIVATE_KEY;
  return publicKey && privateKey ? { subject: config.VAPID_SUBJECT, publicKey, privateKey } : null;
}

export const webPushSender =
  (vapidDetails: Vapid): PushSender =>
  (target, payload) =>
    webpush.sendNotification(target, payload, {
      vapidDetails,
      TTL: TTL_SECONDS,
      timeout: SEND_TIMEOUT_MS,
    });

/** The socket timeout inside web-push only fires on silence; this one also stops a slow trickle. */
function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('push send timed out')), SEND_TIMEOUT_MS);
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
}

/** Runs `task` over `items`, at most `limit` at a time. */
async function inPool<T>(items: T[], limit: number, task: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

const log = (msg: string, fields: Record<string, unknown>) =>
  console.error(JSON.stringify({ level: 'error', msg, ...fields }));

const errorFields = (err: unknown) => ({
  status: (err as { statusCode?: number })?.statusCode,
  error: err instanceof Error ? err.message : String(err),
});

/**
 * Real Web Push when both VAPID keys are configured, otherwise the no-op. `send` is injectable
 * so tests need no network. Nothing here ever throws or rejects: push must not fail a request.
 */
export function createNotifier(db: Db, config: Config, send?: PushSender): Notifier {
  const vapid = vapidFrom(config);
  if (!vapid) return noopNotifier;
  const sendTo = send ?? webPushSender(vapid);

  async function deliver(audience: SQL, message: PushMessage): Promise<void> {
    try {
      // One row per subscription (the endpoint is unique) and the audience is an IN filter, never a
      // join through student_access, so a family with two children is still pushed to once.
      const subscriptions = db
        .select({
          id: pushSubscriptions.id,
          endpoint: pushSubscriptions.endpoint,
          p256dh: pushSubscriptions.p256dh,
          auth: pushSubscriptions.auth,
        })
        .from(pushSubscriptions)
        .innerJoin(users, eq(users.id, pushSubscriptions.userId))
        .where(and(eq(users.active, true), audience))
        .all();
      const { title, body, url, tag } = message;
      const payload = JSON.stringify({ title, body, url, tag });

      await inPool(subscriptions, MAX_CONCURRENT_SENDS, async (sub) => {
        try {
          await withTimeout(
            sendTo(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              payload,
            ),
          );
        } catch (err) {
          const { status, error } = errorFields(err);
          if (status === 404 || status === 410) {
            db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id)).run();
          } else {
            // The endpoint is a capability URL: log the row id, never the endpoint or keys.
            log('push send failed', { subscriptionId: sub.id, status, error });
          }
          return;
        }
        db.update(pushSubscriptions)
          .set({ lastOkAt: new Date().toISOString() })
          .where(eq(pushSubscriptions.id, sub.id))
          .run();
      });
    } catch (err) {
      log('push fan-out failed', errorFields(err));
    }
  }

  return {
    toUsers: (userIds, message) => deliver(inArray(users.id, userIds), message),
    toStudentFamilies: (studentIds, message) =>
      deliver(
        inArray(
          users.id,
          db
            .select({ userId: studentAccess.userId })
            .from(studentAccess)
            .where(inArray(studentAccess.studentId, studentIds)),
        ),
        message,
      ),
    toRoles: (roles, message) => deliver(inArray(users.role, roles), message),
  };
}
