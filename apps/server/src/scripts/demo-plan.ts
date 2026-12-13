/**
 * What the demo students do, as pure functions: when each family pays, who is in class, what
 * everyone scores. The seed then replays this through the real services, so no business rule
 * is re-implemented here: this only decides the story.
 */
import { type AttendanceStatus, dueDateFor, periodLabel, periodsBetween } from '@iqra/shared';
import { addDays, earlier, type Rng } from './demo-data';

// ---------------------------------------------------------------- fees
export type FeeStyle = 'onTime' | 'bulk' | 'prepaid' | 'overdue' | 'partial';

export interface PlannedPayment {
  /** 'YYYY-MM-DD', never in the future. */
  date: string;
  /** Paise. */
  amount: number;
  note: string | null;
}

export interface FeeContext {
  joinedOn: string;
  today: string;
  /** Paise per month. */
  fee: number;
  dueDay: number;
  /** Last billed month of the academic year, e.g. '2027-03'. */
  lastPeriod: string;
}

const monthsText = (periods: string[]): string =>
  periods.length === 1
    ? periodLabel(periods[0]!)
    : `${periodLabel(periods[0]!)} to ${periodLabel(periods.at(-1)!)}`;

/**
 * Every payment a family of this style has made by `today`, oldest first. Each style leaves the
 * ledger in a state the owner would recognise:
 * - onTime: pays one month between the 1st and the due day, every month.
 * - bulk: pays 2 or 3 months together, on a fixed day of the month. Depending on that day and
 *   today it is a month or two ahead, or a few days behind.
 * - prepaid: paid the whole rest of the year when the student joined.
 * - overdue: paid regularly, then stopped 2 to 4 months ago.
 * - partial: paid in full until last month, then only part of the latest month.
 */
export function planPayments(style: FeeStyle, c: FeeContext, rng: Rng): PlannedPayment[] {
  const first = c.joinedOn.slice(0, 7);
  const billed = periodsBetween(first, c.lastPeriod);
  const due = periodsBetween(first, c.today.slice(0, 7)).filter(
    (period) => dueDateFor(period, c.dueDay) <= c.today,
  );

  /** `day` of `period`, but never before the student joined; null while it is still ahead of us. */
  const on = (period: string, day: number): string | null => {
    const date = `${period}-${String(day).padStart(2, '0')}`;
    const when = date < c.joinedOn ? c.joinedOn : date;
    return when <= c.today ? when : null;
  };
  const monthly = (periods: string[], firstDay: number, lastDay: number): PlannedPayment[] =>
    periods.flatMap((period) => {
      const date = on(period, rng.int(firstDay, lastDay));
      return date ? [{ date, amount: c.fee, note: null }] : [];
    });

  switch (style) {
    case 'onTime':
      return monthly(periodsBetween(first, c.today.slice(0, 7)), 1, c.dueDay);

    case 'bulk': {
      const months = rng.int(2, 3);
      const day = rng.int(2, 22);
      const out: PlannedPayment[] = [];
      for (let i = 0; i < billed.length; i += months) {
        const date = on(billed[i]!, day);
        if (!date) break;
        const block = billed.slice(i, i + months);
        out.push({ date, amount: c.fee * block.length, note: monthsText(block) });
      }
      return out;
    }

    case 'prepaid': {
      const date = addDays(c.joinedOn, rng.int(0, 10));
      return [
        {
          date: earlier(date, c.today),
          amount: c.fee * billed.length,
          note: 'Paid the rest of the year in advance',
        },
      ];
    }

    case 'overdue':
      return monthly(due.slice(0, Math.max(0, due.length - rng.int(2, 4))), 3, 12);

    case 'partial': {
      if (due.length === 0) return [];
      const latest = due.at(-1)!;
      const paidInFull = monthly(due.slice(0, -1), 2, 8);
      // 40-70% of the month, in steps of Rs 50.
      const part = Math.round((c.fee * rng.int(40, 70)) / 100 / 5000) * 5000;
      const date = on(latest, rng.int(8, 12)) ?? c.today;
      return [...paidInFull, { date, amount: part, note: 'Part payment, balance to follow' }];
    }
  }
}

// ---------------------------------------------------------------- attendance
// Cumulative chances of P, A and L; whatever is left over is E. With two chronic absentees in 36
// students this comes to roughly 88% present, 6% absent, the rest late or excused.
const USUAL = [0.91, 0.945, 0.975] as const;
const CHRONIC = [0.35, 0.9, 0.95] as const;

export function drawAttendance(rng: Rng, chronic: boolean): AttendanceStatus {
  const [present, absent, late] = chronic ? CHRONIC : USUAL;
  const roll = rng.next();
  return roll < present ? 'P' : roll < absent ? 'A' : roll < late ? 'L' : 'E';
}

// ---------------------------------------------------------------- exam marks
/** How well a student does overall, 0.4 (struggling) to 0.95 (topper). */
export const drawAbility = (rng: Rng): number => 0.4 + 0.55 * ((rng.next() + rng.next()) / 2);

/** Ability plus a bad-day/good-day wobble, to the nearest half mark, kept inside 0..max. */
export function drawMarks(rng: Rng, ability: number, maxMarks: number): number {
  const raw = ability * maxMarks + (rng.next() - 0.5) * 0.16 * maxMarks;
  return Math.min(maxMarks, Math.max(0, Math.round(raw * 2) / 2));
}

/**
 * Lifts the 4th-highest total to equal the 3rd-highest, half a mark at a time across the
 * subjects, so the results show two students sharing a rank. `scores[student][subject]`; `skip`
 * is a student left out of the tie (the absent one). Changes `scores` in place.
 */
export function forceTie(scores: number[][], maxMarks: number[], skip: number): void {
  const total = (student: number) => scores[student]!.reduce((sum, marks) => sum + marks, 0);
  const ranked = scores
    .map((_, student) => student)
    .filter((student) => student !== skip)
    .sort((a, b) => total(b) - total(a));
  const [, , upper, lower] = ranked;
  if (upper === undefined || lower === undefined) return;

  let gap = total(upper) - total(lower);
  const row = scores[lower]!;
  for (let lifted = true; gap > 0 && lifted; ) {
    lifted = false;
    maxMarks.forEach((max, subject) => {
      const lift = Math.min(0.5, gap, max - row[subject]!);
      if (lift <= 0) return;
      row[subject] = row[subject]! + lift;
      gap -= lift;
      lifted = true;
    });
  }
}
