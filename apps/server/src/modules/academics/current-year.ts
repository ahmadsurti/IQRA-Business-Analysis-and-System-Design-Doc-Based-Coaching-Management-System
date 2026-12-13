import { academicYearLabel, defaultYearBounds } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { academicYears } from '../../db/schema';
import { newId } from '../../lib/ids';

export type AcademicYearRow = typeof academicYears.$inferSelect;

/** The year flagged current, or null. */
export function findCurrentYear(db: DbLike): AcademicYearRow | null {
  return db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).get() ?? null;
}

/** Boot-time safety net: guarantees exactly one current academic year (Apr–Mar containing `today`). */
export function ensureCurrentAcademicYear(db: DbLike, today: string): AcademicYearRow {
  const existing = findCurrentYear(db);
  if (existing) return existing;
  const { startsOn, endsOn } = defaultYearBounds(today);
  const label = academicYearLabel(startsOn);
  const byLabel = db.select().from(academicYears).where(eq(academicYears.label, label)).get();
  if (byLabel) {
    db.update(academicYears).set({ isCurrent: true }).where(eq(academicYears.id, byLabel.id)).run();
    return { ...byLabel, isCurrent: true };
  }
  const row = { id: newId(), label, startsOn, endsOn, isCurrent: true };
  db.insert(academicYears).values(row).run();
  return row;
}
