import { type AcademicYear, academicYearLabel, type Batch, formatINR } from '@iqra/shared';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import type { Db, DbLike } from '../../db/client';
import { academicYears, batches, enrollments } from '../../db/schema';
import { type AuditActor, audit } from '../../lib/audit';
import { HttpError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { type AcademicYearRow, findCurrentYear } from './current-year';

const toAcademicYear = (row: AcademicYearRow): AcademicYear => ({
  id: row.id,
  label: row.label,
  startsOn: row.startsOn,
  endsOn: row.endsOn,
  isCurrent: row.isCurrent,
});

/** Inclusive date ranges: sharing even a single day counts as overlapping. */
export const rangesOverlap = (
  a: { startsOn: string; endsOn: string },
  b: { startsOn: string; endsOn: string },
): boolean => a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;

// ---------------------------------------------------------------- academic years
export function listAcademicYears(db: DbLike): AcademicYear[] {
  return db
    .select()
    .from(academicYears)
    .orderBy(desc(academicYears.startsOn))
    .all()
    .map(toAcademicYear);
}

export function createAcademicYear(
  db: Db,
  actor: AuditActor,
  input: { startsOn: string; endsOn: string },
): AcademicYear {
  const label = academicYearLabel(input.startsOn);
  return db.transaction((tx) => {
    const existing = tx.select().from(academicYears).all();
    if (existing.some((year) => year.label === label)) {
      const message = `The ${label} academic year already exists`;
      throw new HttpError(409, 'YEAR_EXISTS', message, { startsOn: message });
    }
    const clash = existing.find((year) => rangesOverlap(year, input));
    if (clash) {
      const message = `These dates overlap the ${clash.label} academic year`;
      throw new HttpError(409, 'YEAR_OVERLAP', message, { startsOn: message });
    }
    const row: AcademicYearRow = { id: newId(), label, ...input, isCurrent: false };
    tx.insert(academicYears).values(row).run();
    audit(tx, actor, {
      action: 'academic_year.created',
      entity: 'academic_year',
      entityId: row.id,
      summary: `Created academic year ${label} (${input.startsOn} to ${input.endsOn})`,
    });
    return toAcademicYear(row);
  });
}

/** Moves the "current" flag in one transaction, so there is never zero or two current years. */
export function setCurrentYear(db: Db, actor: AuditActor, id: string): AcademicYear {
  return db.transaction((tx) => {
    const year = tx.select().from(academicYears).where(eq(academicYears.id, id)).get();
    if (!year) throw notFound('Academic year not found');
    if (year.isCurrent) return toAcademicYear(year);

    const previous = findCurrentYear(tx);
    tx.update(academicYears)
      .set({ isCurrent: false })
      .where(eq(academicYears.isCurrent, true))
      .run();
    tx.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, id)).run();
    audit(tx, actor, {
      action: 'academic_year.current_set',
      entity: 'academic_year',
      entityId: id,
      summary: `Current academic year changed from ${previous?.label ?? 'none'} to ${year.label}`,
    });
    return toAcademicYear({ ...year, isCurrent: true });
  });
}

// ---------------------------------------------------------------- batches
const selectBatches = (db: DbLike) =>
  db
    .select({
      id: batches.id,
      academicYearId: batches.academicYearId,
      academicYearLabel: academicYears.label,
      name: batches.name,
      monthlyFee: batches.monthlyFee,
      active: batches.active,
      studentCount: sql<number>`(
        SELECT count(*) FROM ${enrollments}
        WHERE ${enrollments.batchId} = ${batches.id} AND ${enrollments.status} = 'active'
      )`,
    })
    .from(batches)
    .innerJoin(academicYears, eq(academicYears.id, batches.academicYearId));

function getBatch(db: DbLike, id: string): Batch | null {
  return selectBatches(db).where(eq(batches.id, id)).get() ?? null;
}

/** Defaults to the current academic year when `yearId` is omitted. */
export function listBatches(db: DbLike, filter: { yearId?: string; active?: boolean }): Batch[] {
  const yearId = filter.yearId ?? findCurrentYear(db)?.id;
  if (!yearId) return [];
  return selectBatches(db)
    .where(
      and(
        eq(batches.academicYearId, yearId),
        filter.active === undefined ? undefined : eq(batches.active, filter.active),
      ),
    )
    .orderBy(asc(batches.name), asc(batches.id))
    .all();
}

/** Names are unique per year ignoring case, so "std 10" and "Std 10" cannot both exist. */
function assertBatchNameFree(db: DbLike, yearId: string, name: string, exceptId?: string): void {
  const clash = db
    .select({ id: batches.id })
    .from(batches)
    .where(
      and(
        eq(batches.academicYearId, yearId),
        sql`lower(${batches.name}) = lower(${name})`,
        exceptId ? ne(batches.id, exceptId) : undefined,
      ),
    )
    .get();
  if (clash) {
    const message = `A batch named "${name}" already exists in this academic year`;
    throw new HttpError(409, 'BATCH_EXISTS', message, { name: message });
  }
}

export function createBatch(
  db: Db,
  actor: AuditActor,
  input: { academicYearId: string; name: string; monthlyFee: number; active: boolean },
): Batch {
  return db.transaction((tx) => {
    const year = tx
      .select()
      .from(academicYears)
      .where(eq(academicYears.id, input.academicYearId))
      .get();
    if (!year) throw notFound('Academic year not found', 'YEAR_NOT_FOUND');
    assertBatchNameFree(tx, year.id, input.name);

    const id = newId();
    tx.insert(batches)
      .values({ id, ...input })
      .run();
    audit(tx, actor, {
      action: 'batch.created',
      entity: 'batch',
      entityId: id,
      summary: `Created batch ${input.name} (${year.label}) at ${formatINR(input.monthlyFee)} a month`,
      details: { academicYearId: year.id, monthlyFee: input.monthlyFee, active: input.active },
    });
    return getBatch(tx, id)!;
  });
}

const BATCH_FIELDS = ['name', 'monthlyFee', 'active'] as const;

/**
 * A new default fee only affects students created afterwards: fee plans copy the amount
 * when a student is added, so existing plans and charges are untouched.
 */
export function updateBatch(
  db: Db,
  actor: AuditActor,
  id: string,
  patch: { name?: string; monthlyFee?: number; active?: boolean },
): Batch {
  return db.transaction((tx) => {
    const current = tx.select().from(batches).where(eq(batches.id, id)).get();
    if (!current) throw notFound('Batch not found');
    const next = {
      name: patch.name ?? current.name,
      monthlyFee: patch.monthlyFee ?? current.monthlyFee,
      active: patch.active ?? current.active,
    };
    const changed = BATCH_FIELDS.filter((field) => next[field] !== current[field]);
    if (changed.length === 0) return getBatch(tx, id)!;
    if (changed.includes('name')) assertBatchNameFree(tx, current.academicYearId, next.name, id);

    tx.update(batches).set(next).where(eq(batches.id, id)).run();
    const parts = changed.map((field) => {
      if (field === 'name') return `renamed to ${next.name}`;
      if (field === 'active') return next.active ? 'reactivated' : 'deactivated';
      return `monthly fee ${formatINR(current.monthlyFee)} to ${formatINR(next.monthlyFee)}`;
    });
    audit(tx, actor, {
      action: 'batch.updated',
      entity: 'batch',
      entityId: id,
      summary: `Batch ${current.name}: ${parts.join(', ')}`,
      details: {
        before: Object.fromEntries(changed.map((field) => [field, current[field]])),
        after: Object.fromEntries(changed.map((field) => [field, next[field]])),
      },
    });
    return getBatch(tx, id)!;
  });
}
