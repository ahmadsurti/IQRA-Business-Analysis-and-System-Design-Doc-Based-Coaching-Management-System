import { formatDate, todayIST } from '@iqra/shared';

const DAY_MS = 86_400_000;

/** When a notice went up: "Today", "Yesterday", then the plain date. `createdAt` is a UTC instant; days are IST days. */
export function postedLabel(createdAt: string, now: Date = new Date()): string {
  const day = todayIST(new Date(createdAt));
  if (day === todayIST(now)) return 'Today';
  if (day === todayIST(new Date(now.getTime() - DAY_MS))) return 'Yesterday';
  return formatDate(day);
}
