/**
 * Business dates are `YYYY-MM-DD` strings in Asia/Kolkata. India has no DST,
 * so a fixed +05:30 offset is exact and needs no timezone database.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const todayIST = (now: Date = new Date()): string =>
  new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

export const currentPeriodIST = (now: Date = new Date()): string => todayIST(now).slice(0, 7);

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isValidPeriod(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** '2026-10', 3 -> '2027-01' */
export function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** Inclusive list of periods: ('2026-04','2026-06') -> ['2026-04','2026-05','2026-06'] */
export function periodsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let p = first; p <= last && out.length < 120; p = addMonths(p, 1)) out.push(p);
  return out;
}

/** The date a month's fee falls due. `dueDay` is clamped to 1..28 so every month has it. */
export function dueDateFor(period: string, dueDay: number): string {
  const day = Math.min(28, Math.max(1, Math.trunc(dueDay)));
  return `${period}-${String(day).padStart(2, '0')}`;
}

/** '2026-10' -> 'Oct 2026' */
export function periodLabel(period: string): string {
  const [y, m] = period.split('-') as [string, string];
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** '2026-10-05' -> '5 Oct 2026' */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-') as [string, string, string];
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Academic-year label for a start date: '2026-04-01' -> '2026-27' */
export function academicYearLabel(startsOn: string): string {
  const y = Number(startsOn.slice(0, 4));
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** Start of the academic year (1 April) that contains `date`. */
export function defaultYearBounds(date: string): { startsOn: string; endsOn: string } {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const startYear = m >= 4 ? y : y - 1;
  return { startsOn: `${startYear}-04-01`, endsOn: `${startYear + 1}-03-31` };
}
