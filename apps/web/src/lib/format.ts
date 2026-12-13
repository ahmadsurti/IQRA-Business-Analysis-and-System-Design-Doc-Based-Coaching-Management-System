import { clsx } from 'clsx';

export const cn = clsx;

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** 9876543210 -> "98765 43210" */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '—';
  return phone.length === 10 ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

export const pluralize = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

/** 'YYYY-MM-DD' for an <input type="date"> default, in IST regardless of the device timezone. */
export { todayIST } from '@iqra/shared';
