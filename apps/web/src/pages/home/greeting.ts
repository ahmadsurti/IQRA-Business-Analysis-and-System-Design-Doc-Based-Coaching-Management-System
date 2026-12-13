import { formatDate, todayIST } from '@iqra/shared';

/** Time-of-day greeting by the clock on the person's own phone. Small hours get a plain "Hello". */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 5) return 'Hello';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: 'Asia/Kolkata' });

/** "Sunday, 13 Dec 2026" for the business day (IST), whatever timezone the device is in. */
export const todayLabel = (now: Date = new Date()): string =>
  `${weekday.format(now)}, ${formatDate(todayIST(now))}`;
