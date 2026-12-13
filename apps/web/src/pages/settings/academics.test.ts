import { describe, expect, it } from 'vitest';
import { suggestYearBounds } from './academics';

describe('suggestYearBounds', () => {
  it('suggests the year containing today when none exist', () => {
    expect(suggestYearBounds([], '2026-12-13')).toEqual({
      startsOn: '2026-04-01',
      endsOn: '2027-03-31',
    });
    expect(suggestYearBounds([], '2027-02-01').startsOn).toBe('2026-04-01');
  });
  it('skips years that already exist', () => {
    const years = [{ label: '2026-27' }, { label: '2027-28' }];
    expect(suggestYearBounds(years, '2026-12-13')).toEqual({
      startsOn: '2028-04-01',
      endsOn: '2029-03-31',
    });
  });
  it('fills an earlier gap before moving on', () => {
    expect(suggestYearBounds([{ label: '2027-28' }], '2026-12-13').startsOn).toBe('2026-04-01');
  });
});
