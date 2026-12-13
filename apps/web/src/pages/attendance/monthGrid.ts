import { type AttendanceStatus, formatDate, type StudentAttendance } from '@iqra/shared';

/**
 * Month calendar for one student. Weeks start on SUNDAY by default: that is how the printed and phone
 * calendars families already read. Pass 1 for Monday-first.
 *
 * Everything here is plain arithmetic on 'YYYY-MM-DD' strings. A business date is never turned into a
 * Date object, so the device time zone cannot shift a day.
 */
export type WeekStart = 0 | 1;
export const WEEK_STARTS_ON: WeekStart = 0;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
// Sakamoto's month offsets for the day-of-week formula.
const OFFSETS = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4] as const;

export const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** '2028-02' -> 29 */
export function daysInMonth(period: string): number {
  const [y, m] = period.split('-').map(Number) as [number, number];
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(date: string): number {
  const [year, m, d] = date.split('-').map(Number) as [number, number, number];
  const y = m < 3 ? year - 1 : year;
  const leapDays = Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
  return (y + leapDays + (OFFSETS[m - 1] as number) + d) % 7;
}

/** '2026-12-13' -> 'Sun, 13 Dec 2026' */
export const dayLabel = (date: string): string =>
  `${WEEKDAYS[weekdayOf(date)]}, ${formatDate(date)}`;

/** Column headers in display order: ['Sun', 'Mon', ...] or, for 1, ['Mon', ..., 'Sun']. */
export const weekdayHeaders = (weekStartsOn: WeekStart = WEEK_STARTS_ON): string[] => [
  ...WEEKDAYS.slice(weekStartsOn),
  ...WEEKDAYS.slice(0, weekStartsOn),
];

/** 'none' = no class recorded, 'future' = the day has not happened yet. */
export type DayState = AttendanceStatus | 'none' | 'future';
export type DayMark = Pick<StudentAttendance['days'][number], 'status' | 'batchName' | 'title'>;
export interface DayCell {
  date: string;
  day: number;
  state: DayState;
  /** Every session that day (a child in two batches can have two). */
  marks: DayMark[];
}

// When a child has several sessions in one day, the cell shows the one a parent most needs to see.
const MOST_NOTABLE: AttendanceStatus[] = ['A', 'L', 'E', 'P'];

/** Weeks as rows of 7; `null` pads the days of the neighbouring months. */
export function buildMonthGrid(
  month: string,
  days: StudentAttendance['days'],
  today: string,
  weekStartsOn: WeekStart = WEEK_STARTS_ON,
): (DayCell | null)[][] {
  const byDate = new Map<string, DayMark[]>();
  for (const { date, status, batchName, title } of days) {
    byDate.set(date, [...(byDate.get(date) ?? []), { status, batchName, title }]);
  }

  const cells: (DayCell | null)[] = Array.from(
    { length: (weekdayOf(`${month}-01`) - weekStartsOn + 7) % 7 },
    () => null,
  );
  for (let day = 1; day <= daysInMonth(month); day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const marks = byDate.get(date) ?? [];
    const notable = MOST_NOTABLE.find((s) => marks.some((m) => m.status === s));
    cells.push({ date, day, marks, state: notable ?? (date > today ? 'future' : 'none') });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (DayCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
