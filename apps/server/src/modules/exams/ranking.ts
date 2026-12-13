/**
 * Pure result arithmetic. Marks may be fractional (7.5), so everything is summed and compared
 * in hundredths (integers) and divided by 100 once at the end: 0.1 + 0.2 is exactly 0.3 here.
 */

export interface RankInput {
  studentId: string;
  total: number;
  /** At least one subject has a real (non-absent) mark. Everyone else is unranked. */
  entered: boolean;
}
export type Ranked<T> = T & { rank: number | null };

const toHundredths = (marks: number) => Math.round(marks * 100);

/** Marks are stored with at most two decimals; anything finer would silently lose precision. */
export const hasValidPrecision = (marks: number): boolean => toHundredths(marks) / 100 === marks;

export const sumMarks = (marks: readonly number[]): number =>
  marks.reduce((sum, m) => sum + toHundredths(m), 0) / 100;

/** total / maxTotal * 100, rounded to 2 decimals. */
export const percentOf = (total: number, maxTotal: number): number =>
  Math.round((toHundredths(total) * 100) / maxTotal) / 100;

/**
 * Standard competition ranking on total, highest first: 1, 2, 2, 4. Unranked students
 * (`entered` false) follow with rank null. Ties keep the order of `rows`, so pass them sorted
 * by name.
 */
export function rankResults<T extends RankInput>(rows: readonly T[]): Ranked<T>[] {
  const ranked = rows
    .filter((r) => r.entered)
    .sort((a, b) => toHundredths(b.total) - toHundredths(a.total));
  let rank = 0;
  const withRank = ranked.map((row, i): Ranked<T> => {
    if (i === 0 || toHundredths(row.total) !== toHundredths(ranked[i - 1]!.total)) rank = i + 1;
    return { ...row, rank };
  });
  const unranked = rows.filter((r) => !r.entered).map((row): Ranked<T> => ({ ...row, rank: null }));
  return [...withRank, ...unranked];
}

/** Average (2 decimals) and highest of the ranked students' totals; null when nobody is ranked. */
export function classStats(totals: readonly number[]): {
  average: number | null;
  highest: number | null;
} {
  if (totals.length === 0) return { average: null, highest: null };
  const sum = totals.reduce((s, t) => s + toHundredths(t), 0);
  return {
    average: Math.round(sum / totals.length) / 100,
    highest: Math.max(...totals.map(toHundredths)) / 100,
  };
}
