import { type AuthUser, type Notice, type noticeSchema, todayIST } from '@iqra/shared';
import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, DbLike } from '../../db/client';
import { batches, enrollments, notices, studentAccess, users } from '../../db/schema';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import type { Notifier, PushMessage } from '../../lib/notifier';

export type NoticeInput = z.output<typeof noticeSchema>;

const noticeSelect = (db: DbLike) =>
  db
    .select({ notice: notices, batchName: batches.name, createdByName: users.name })
    .from(notices)
    .leftJoin(batches, eq(batches.id, notices.batchId))
    .leftJoin(users, eq(users.id, notices.createdBy));

type NoticeRow = ReturnType<ReturnType<typeof noticeSelect>['all']>[number];

function toNotice({ notice: n, batchName, createdByName }: NoticeRow, today: string): Notice {
  return {
    id: n.id,
    title: n.title,
    body: n.body,
    audience: n.audience,
    batchId: n.batchId,
    batchName,
    pinned: n.pinned,
    expiresOn: n.expiresOn,
    expired: n.expiresOn !== null && n.expiresOn < today,
    createdAt: n.createdAt,
    createdByName,
  };
}

/**
 * Pinned first, then newest. Owner/staff see every non-deleted notice (expired ones flagged).
 * A family sees `all` notices plus those of batches a linked student is actively enrolled in,
 * and never an expired one.
 */
export function listNotices(db: DbLike, user: AuthUser, today: string): Notice[] {
  const live = isNull(notices.deletedAt);
  const where =
    user.role !== 'family'
      ? live
      : and(
          live,
          or(isNull(notices.expiresOn), gte(notices.expiresOn, today)),
          or(
            eq(notices.audience, 'all'),
            inArray(
              notices.batchId,
              db
                .select({ batchId: enrollments.batchId })
                .from(enrollments)
                .innerJoin(studentAccess, eq(studentAccess.studentId, enrollments.studentId))
                .where(and(eq(studentAccess.userId, user.id), eq(enrollments.status, 'active'))),
            ),
          ),
        );
  return noticeSelect(db)
    .where(where)
    .orderBy(desc(notices.pinned), desc(notices.createdAt), sql`notices.rowid desc`)
    .all()
    .map((row) => toNotice(row, today));
}

export function createNotice(db: Db, input: NoticeInput, actor: AuthUser, now: Date): Notice {
  const today = todayIST(now);
  return db.transaction((tx) => {
    // `all` notices have no batch, whatever the client sent along.
    const batchId = input.audience === 'batch' ? (input.batchId ?? null) : null;
    if (
      batchId &&
      !tx.select({ id: batches.id }).from(batches).where(eq(batches.id, batchId)).get()
    ) {
      throw new HttpError(422, 'VALIDATION', 'Choose a valid batch', {
        batchId: 'Choose a valid batch',
      });
    }
    const id = newId();
    tx.insert(notices)
      .values({
        id,
        title: input.title,
        body: input.body,
        audience: input.audience,
        batchId,
        pinned: input.pinned,
        expiresOn: input.expiresOn,
        createdBy: actor.id,
        createdAt: now.toISOString(),
      })
      .run();
    const created = toNotice(noticeSelect(tx).where(eq(notices.id, id)).get()!, today);
    audit(tx, actor, {
      action: 'notice.created',
      entity: 'notice',
      entityId: id,
      summary: `Posted notice "${created.title}" to ${created.batchName ? `batch ${created.batchName}` : 'all families'}`,
      details: {
        title: created.title,
        audience: created.audience,
        batchId,
        pinned: created.pinned,
        expiresOn: created.expiresOn,
      },
    });
    return created;
  });
}

/** Soft delete: the row stays for the record, it just stops being listed. */
export function deleteNotice(db: Db, id: string, actor: AuthUser, now: Date): void {
  db.transaction((tx) => {
    const notice = tx
      .select({ title: notices.title })
      .from(notices)
      .where(and(eq(notices.id, id), isNull(notices.deletedAt)))
      .get();
    if (!notice) throw notFound('Notice not found');
    tx.update(notices).set({ deletedAt: now.toISOString() }).where(eq(notices.id, id)).run();
    audit(tx, actor, {
      action: 'notice.deleted',
      entity: 'notice',
      entityId: id,
      summary: `Deleted notice "${notice.title}"`,
      details: { title: notice.title },
    });
  });
}

// Whole code points, so a cut never splits an emoji into a broken character.
const clip = (text: string, max: number) => [...text].slice(0, max).join('');

export const noticeMessage = (notice: Notice): PushMessage => ({
  title: clip(notice.title, 60),
  body: clip(notice.body, 120),
  url: '/notices',
});

/** Fire-and-forget. A notice that is already expired is invisible to families, so it is not announced. */
export function pushNotice(db: DbLike, notifier: Notifier, notice: Notice): void {
  if (notice.expired) return;
  const message = noticeMessage(notice);
  if (!notice.batchId) {
    void notifier.toRoles(['family'], message);
    return;
  }
  const studentIds = db
    .select({ id: enrollments.studentId })
    .from(enrollments)
    .where(and(eq(enrollments.batchId, notice.batchId), eq(enrollments.status, 'active')))
    .all()
    .map((r) => r.id);
  void notifier.toStudentFamilies(studentIds, message);
}
