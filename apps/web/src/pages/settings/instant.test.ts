import { describe, expect, it } from 'vitest';
import { formatInstant, istClock, istDate } from './instant';

describe('IST instants', () => {
  it('moves to the next calendar day when UTC evening is IST night', () => {
    expect(istDate('2026-12-12T22:35:00.000Z')).toBe('2026-12-13');
    expect(formatInstant('2026-12-12T22:35:00.000Z')).toBe('13 Dec 2026, 4:05 am');
  });
  it('uses a 12-hour clock', () => {
    expect(istClock('2026-12-13T06:30:00.000Z')).toBe('12:00 pm');
    expect(istClock('2026-12-13T18:29:00.000Z')).toBe('11:59 pm');
    expect(istClock('2026-12-13T18:30:00.000Z')).toBe('12:00 am');
  });
});
