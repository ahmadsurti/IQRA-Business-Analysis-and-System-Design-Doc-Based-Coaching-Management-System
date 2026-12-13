import type { pushSubscribeSchema } from '@iqra/shared';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db } from '../../db/client';
import { pushSubscriptions } from '../../db/schema';
import { newId } from '../../lib/ids';

export const MAX_SUBSCRIPTIONS_PER_USER = 10;

export type SubscribeInput = z.infer<typeof pushSubscribeSchema>;

/**
 * Registers a device for `userId`. An endpoint belongs to one browser profile, so if it is
 * already registered (to anyone, e.g. a shared phone) it moves to this user. The user's other
 * subscriptions beyond the cap are dropped oldest-first; the one being registered always stays.
 */
export function subscribe(db: Db, userId: string, input: SubscribeInput, now: Date): void {
  db.transaction((tx) => {
    const others = tx
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(
        and(eq(pushSubscriptions.userId, userId), ne(pushSubscriptions.endpoint, input.endpoint)),
      )
      .orderBy(desc(pushSubscriptions.createdAt), sql`push_subscriptions.rowid desc`)
      .all();
    const doomed = others.slice(MAX_SUBSCRIPTIONS_PER_USER - 1).map((row) => row.id);
    if (doomed.length > 0) {
      tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, doomed)).run();
    }

    const fresh = {
      userId,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      createdAt: now.toISOString(),
      lastOkAt: null,
    };
    tx.insert(pushSubscriptions)
      .values({ id: newId(), endpoint: input.endpoint, ...fresh })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: fresh })
      .run();
  });
}

/** Only ever removes the caller's own subscription; anything else is silently a no-op. */
export function unsubscribe(db: Db, userId: string, endpoint: string): void {
  db.delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)))
    .run();
}
