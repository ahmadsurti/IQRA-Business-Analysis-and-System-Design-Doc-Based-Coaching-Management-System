import { formatDate } from '@iqra/shared';

// India has no DST, so a fixed +05:30 offset is exact (same approach as todayIST in the shared package).
const IST_OFFSET_MS = 330 * 60 * 1000;
const toIST = (iso: string): string => new Date(Date.parse(iso) + IST_OFFSET_MS).toISOString();

/** The IST calendar day of an instant: '2026-12-12T22:35:00Z' -> '2026-12-13'. */
export const istDate = (iso: string): string => toIST(iso).slice(0, 10);

/** The IST wall-clock time of an instant: '4:05 am'. */
export function istClock(iso: string): string {
  const ist = toIST(iso);
  const hour = Number(ist.slice(11, 13));
  return `${hour % 12 || 12}:${ist.slice(14, 16)} ${hour < 12 ? 'am' : 'pm'}`;
}

/** '13 Dec 2026, 4:05 am' (IST). */
export const formatInstant = (iso: string): string =>
  `${formatDate(istDate(iso))}, ${istClock(iso)}`;
