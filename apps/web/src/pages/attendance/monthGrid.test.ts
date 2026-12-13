import { describe, expect, it } from 'vitest';
import {
  buildMonthGrid,
  dayLabel,
  daysInMonth,
  isLeapYear,
  weekdayHeaders,
  weekdayOf,
} from './monthGrid';

const mark = (date: string, status: 'P' | 'A' | 'L' | 'E', batchName = 'Std 9') => ({
  date,
  status,
  batchName,
  title: null,
});

const flat = (weeks: ReturnType<typeof buildMonthGrid>) => weeks.flat();

describe('calendar arithmetic', () => {
  it('knows leap years, including the century rules', () => {
    expect([2024, 2028, 2000].every(isLeapYear)).toBe(true);
    expect([2026, 2100, 1900].some(isLeapYear)).toBe(false);
  });

  it('counts the days in every kind of month', () => {
    expect(daysInMonth('2026-01')).toBe(31);
    expect(daysInMonth('2026-04')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('1900-02')).toBe(28);
    expect(daysInMonth('2000-02')).toBe(29);
  });

  it('finds the weekday without a Date (0 = Sunday)', () => {
    expect(weekdayOf('2026-12-13')).toBe(0);
    expect(weekdayOf('2026-12-01')).toBe(2);
    expect(weekdayOf('2024-02-29')).toBe(4);
    expect(weekdayOf('2000-02-29')).toBe(2);
    expect(weekdayOf('1900-03-01')).toBe(4);
    expect(weekdayOf('2027-01-01')).toBe(5);
  });

  it('labels a day with its weekday', () => {
    expect(dayLabel('2026-12-13')).toBe('Sun, 13 Dec 2026');
  });

  it('rotates the column headers to the week start', () => {
    expect(weekdayHeaders()[0]).toBe('Sun');
    expect(weekdayHeaders(1)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });
});

describe('buildMonthGrid', () => {
  it('lays out Dec 2026 Sunday-first: two blank days, then 1st on Tuesday', () => {
    const weeks = buildMonthGrid('2026-12', [], '2026-12-31');
    expect(weeks).toHaveLength(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]?.slice(0, 3).map((c) => c?.day ?? null)).toEqual([null, null, 1]);
    expect(weeks[4]?.map((c) => c?.day ?? null)).toEqual([27, 28, 29, 30, 31, null, null]);
  });

  it('can start the week on Monday', () => {
    const weeks = buildMonthGrid('2026-12', [], '2026-12-31', 1);
    expect(weeks[0]?.map((c) => c?.day ?? null)).toEqual([null, 1, 2, 3, 4, 5, 6]);
  });

  it('fits a 28-day February starting on a Sunday into exactly four weeks', () => {
    const weeks = buildMonthGrid('2026-02', [], '2026-12-31');
    expect(weeks).toHaveLength(4);
    expect(flat(weeks).every((c) => c !== null)).toBe(true);
    // The same month needs a fifth row when weeks start on Monday.
    expect(buildMonthGrid('2026-02', [], '2026-12-31', 1)).toHaveLength(5);
  });

  it('has a 29th in a leap February and not in a normal one', () => {
    const days = (month: string) =>
      flat(buildMonthGrid(month, [], '2099-01-01')).flatMap((c) => (c ? [c.day] : []));
    expect(days('2028-02').at(-1)).toBe(29);
    expect(days('2027-02').at(-1)).toBe(28);
  });

  it('marks recorded days, plain days with no class, and days still to come', () => {
    const weeks = buildMonthGrid(
      '2026-12',
      [
        mark('2026-12-01', 'P'),
        mark('2026-12-02', 'A'),
        mark('2026-12-03', 'L'),
        mark('2026-12-04', 'E'),
      ],
      '2026-12-10',
    );
    const byDay = new Map(flat(weeks).flatMap((c) => (c ? [[c.day, c.state] as const] : [])));
    expect([1, 2, 3, 4].map((d) => byDay.get(d))).toEqual(['P', 'A', 'L', 'E']);
    expect(byDay.get(5)).toBe('none');
    expect(byDay.get(10)).toBe('none');
    expect(byDay.get(11)).toBe('future');
  });

  it('shows the absence when a child has two sessions on one day, and keeps both', () => {
    const weeks = buildMonthGrid(
      '2026-12',
      [mark('2026-12-07', 'P', 'Maths'), mark('2026-12-07', 'A', 'Science')],
      '2026-12-31',
    );
    const cell = flat(weeks).find((c) => c?.day === 7);
    expect(cell?.state).toBe('A');
    expect(cell?.marks.map((m) => m.batchName)).toEqual(['Maths', 'Science']);
  });

  it('ignores marks that belong to another month', () => {
    const weeks = buildMonthGrid('2026-12', [mark('2026-11-30', 'A')], '2026-12-31');
    expect(flat(weeks).some((c) => c?.state === 'A')).toBe(false);
  });
});
