import type { AuditEntry } from '@iqra/shared';
import { desc, eq, lt, sql } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { auditLog } from '../../db/schema';

type AuditRow = typeof auditLog.$inferSelect;

const toEntry = (row: AuditRow): AuditEntry => ({
  id: row.id,
  at: row.at,
  actorName: row.actorName,
  action: row.action,
  entity: row.entity,
  entityId: row.entityId,
  summary: row.summary,
});

// rowid breaks ties between entries written in the same millisecond, in insertion order.
const newestFirst = [desc(auditLog.at), sql`rowid DESC`] as const;

/**
 * Newest first, strictly before `before` (an ISO instant) when given. Callers page by passing
 * the last entry's `at`. Bulk writes can put many entries in one millisecond, so a page that
 * ends inside such a group is extended to include the whole group: otherwise the next page
 * (`at < before`) would silently skip the rest of it.
 */
export function listAudit(db: DbLike, opts: { limit: number; before?: string }): AuditEntry[] {
  const page = db
    .select()
    .from(auditLog)
    .where(opts.before ? lt(auditLog.at, opts.before) : undefined)
    .orderBy(...newestFirst)
    .limit(opts.limit)
    .all();
  const last = page.at(-1);
  if (!last || page.length < opts.limit) return page.map(toEntry);

  const group = db
    .select()
    .from(auditLog)
    .where(eq(auditLog.at, last.at))
    .orderBy(...newestFirst)
    .all();
  return [...page.filter((row) => row.at !== last.at), ...group].map(toEntry);
}
