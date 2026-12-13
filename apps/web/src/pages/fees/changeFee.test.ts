import { describe, expect, it } from 'vitest';
import { effectiveFromChoices } from './changeFee';

const line = (period: string | null, remaining: number) => ({ period, remaining });

describe('effectiveFromChoices', () => {
  const lines = [
    line('2026-10', 0),
    line('2026-11', 0),
    line('2026-12', 150000),
    line('2027-01', 150000),
    line('2027-02', 150000),
    line('2027-03', 150000),
  ];

  it('starts at the oldest month not paid in full and ends at the year end', () => {
    const { options } = effectiveFromChoices(lines, '2027-03', '2026-12');
    expect(options).toEqual(['2026-12', '2027-01', '2027-02', '2027-03']);
  });

  it('defaults to next month', () => {
    expect(effectiveFromChoices(lines, '2027-03', '2026-12').initial).toBe('2027-01');
  });

  it('defaults to the last month when next month is past the year end', () => {
    expect(effectiveFromChoices(lines, '2027-03', '2027-03').initial).toBe('2027-03');
  });

  it('ignores one-off charges when finding the first open month', () => {
    const withBooks = [line(null, 50000), ...lines];
    expect(effectiveFromChoices(withBooks, '2027-03', '2026-12').options[0]).toBe('2026-12');
  });

  it('offers the coming year when there is no plan yet', () => {
    const { options, initial } = effectiveFromChoices([], null, '2026-12');
    expect(options).toHaveLength(12);
    expect(options[0]).toBe('2026-12');
    expect(initial).toBe('2027-01');
  });

  it('still offers something when the whole year is paid', () => {
    const paid = [line('2027-03', 0)];
    expect(effectiveFromChoices(paid, '2027-03', '2027-03').options).toEqual(['2027-03']);
  });
});
