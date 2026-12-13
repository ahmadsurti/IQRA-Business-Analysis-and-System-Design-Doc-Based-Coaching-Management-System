import { addMonths, periodsBetween, type StatementLine } from '@iqra/shared';

/**
 * Months the owner may start a new monthly fee from. Fully paid months are left out (the server
 * never touches them), so the list runs from the oldest month that is not paid in full to the
 * end of the academic year. The default is next month (or the last month of the year): a hike or concession rarely rewrites the past.
 */
export function effectiveFromChoices(
  lines: readonly Pick<StatementLine, 'period' | 'remaining'>[],
  lastPeriod: string | null,
  currentPeriod: string,
): { options: string[]; initial: string } {
  const firstOpen =
    lines.find((l) => l.period !== null && l.remaining > 0)?.period ?? currentPeriod;
  const options = periodsBetween(firstOpen, lastPeriod ?? addMonths(currentPeriod, 11));
  if (options.length === 0) return { options: [currentPeriod], initial: currentPeriod };
  const next = addMonths(currentPeriod, 1);
  return {
    options,
    initial: options.find((p) => p >= next) ?? (options[options.length - 1] as string),
  };
}
