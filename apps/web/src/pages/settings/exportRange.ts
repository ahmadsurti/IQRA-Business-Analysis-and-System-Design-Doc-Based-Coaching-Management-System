import { addMonths } from '@iqra/shared';

/**
 * Why a date range cannot be exported, or null. The server refuses ranges over 366 days; checking
 * here keeps that failure out of a download that would only say "could not download".
 * Business dates are compared as strings, never as Date objects.
 */
export function rangeProblem(from: string, to: string): string | null {
  if (!from || !to) return 'Choose both dates.';
  if (to < from) return 'The end date cannot be before the start date.';
  // Last allowed day is the day before the same date one year on.
  if (to >= `${addMonths(from.slice(0, 7), 12)}-${from.slice(8)}`) {
    return 'Choose a range of one year or less.';
  }
  return null;
}
