import type { ResultRow, StudentResult } from '@iqra/shared';

const marksFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });

/** 17.5 -> "17.5", 40 -> "40". Marks are never money, so no rupee formatting. */
export const formatMarks = (marks: number): string => marksFormat.format(marks);

/** 86.667 -> "86.7%"; null (nobody to compare / absent throughout) -> a dash. */
export const formatPercent = (percent: number | null): string =>
  percent === null ? '—' : `${percentFormat.format(percent)}%`;

/** "3 of 24", or "Not ranked" for a student with no marks (absent throughout). */
export const rankLabel = (rank: number | null, rankedOf: number): string =>
  rank === null ? 'Not ranked' : `${rank} of ${rankedOf}`;

/** What one subject box shows: the mark, an explicit "Absent", or a dash for "not entered". */
export const markText = (cell: { marks: number | null; absent: boolean }): string =>
  cell.absent ? 'Absent' : cell.marks === null ? '—' : formatMarks(cell.marks);

/** Ranks that more than one student holds: with 1, 2, 2, 4 that is {2}. */
export const tiedRanks = (rows: readonly { rank: number | null }[]): Set<number> => {
  const seen = new Set<number>();
  const tied = new Set<number>();
  for (const { rank } of rows) {
    if (rank === null) continue;
    if (seen.has(rank)) tied.add(rank);
    seen.add(rank);
  }
  return tied;
};

/** Everyone sharing first place. */
export const toppers = (rows: readonly Pick<ResultRow, 'rank' | 'name'>[]): string[] =>
  rows.filter((r) => r.rank === 1).map((r) => r.name);

export const percentOfMax = (value: number, max: number): number =>
  max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;

/**
 * Bar colour for a percentage. 35 is the usual school pass mark; colour is only ever a second signal
 * next to the printed numbers.
 */
export const PASS_PERCENT = 35;
const STRONG_PERCENT = 60;
export type Tone = 'good' | 'warn' | 'bad';
export const toneOf = (percent: number): Tone =>
  percent >= STRONG_PERCENT ? 'good' : percent >= PASS_PERCENT ? 'warn' : 'bad';

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface Summary {
  exams: number;
  average: number;
  /** Latest minus the one before, in percentage points. null with a single exam. */
  delta: number | null;
  /** Oldest to newest, at most the last eight: what the sparkline draws. */
  series: number[];
}

/** `results` come newest first (as the API returns them). Exams with no percentage (absent throughout) are skipped. */
export function summarize(results: readonly Pick<StudentResult, 'percent'>[]): Summary | null {
  const percents = results.flatMap((r) => (r.percent === null ? [] : [r.percent]));
  const [latest, previous] = percents;
  if (latest === undefined) return null;
  return {
    exams: percents.length,
    average: round1(percents.reduce((a, b) => a + b, 0) / percents.length),
    delta: previous === undefined ? null : round1(latest - previous),
    series: percents.slice(0, 8).reverse(),
  };
}

export function trendText(delta: number): string {
  if (delta === 0) return 'Same as the last exam';
  const points = `${percentFormat.format(Math.abs(delta))} ${Math.abs(delta) === 1 ? 'point' : 'points'}`;
  return `${delta > 0 ? 'Up' : 'Down'} ${points} since the last exam`;
}

/** Text twin of the sparkline, for screen readers. */
export const describeSeries = (series: readonly number[]): string =>
  `Percentage in each exam, oldest to newest: ${series.map((p) => formatPercent(p)).join(', ')}`;

/** Chart coordinates on a fixed 0-100% scale, so a small change never looks like a cliff. Newest is last. */
export function sparklineCoords(
  series: readonly number[],
  width: number,
  height: number,
  pad = 4,
): [number, number][] {
  const step = series.length > 1 ? (width - pad * 2) / (series.length - 1) : 0;
  return series.map((value, i) => [
    round1(series.length > 1 ? pad + i * step : width / 2),
    round1(height - pad - (percentOfMax(value, 100) / 100) * (height - pad * 2)),
  ]);
}
