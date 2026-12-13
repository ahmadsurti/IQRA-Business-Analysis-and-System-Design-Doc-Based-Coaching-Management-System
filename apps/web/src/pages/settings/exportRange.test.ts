import { describe, expect, it } from 'vitest';
import { rangeProblem } from './exportRange';

describe('rangeProblem', () => {
  it('accepts a normal range, including a single day', () => {
    expect(rangeProblem('2026-04-01', '2026-12-13')).toBeNull();
    expect(rangeProblem('2026-12-13', '2026-12-13')).toBeNull();
  });
  it('accepts a full academic year but not a day more', () => {
    expect(rangeProblem('2026-04-01', '2027-03-31')).toBeNull();
    expect(rangeProblem('2026-04-01', '2027-04-01')).toMatch(/one year/);
  });
  it('handles a range that spans 29 February', () => {
    expect(rangeProblem('2027-03-01', '2028-02-29')).toBeNull();
    expect(rangeProblem('2027-03-01', '2028-03-01')).toMatch(/one year/);
  });
  it('rejects a reversed or incomplete range', () => {
    expect(rangeProblem('2026-12-13', '2026-12-12')).toMatch(/before/);
    expect(rangeProblem('', '2026-12-12')).toMatch(/both dates/);
    expect(rangeProblem('2026-12-13', '')).toMatch(/both dates/);
  });
});
