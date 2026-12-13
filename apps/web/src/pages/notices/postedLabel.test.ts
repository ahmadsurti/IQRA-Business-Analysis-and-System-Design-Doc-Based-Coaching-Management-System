import { describe, expect, it } from 'vitest';
import { postedLabel } from './postedLabel';

// 10:00 IST on 13 Dec 2026
const now = new Date('2026-12-13T04:30:00Z');

describe('postedLabel', () => {
  it('says Today for any time on the current IST day', () => {
    expect(postedLabel('2026-12-13T04:00:00Z', now)).toBe('Today');
    // 00:15 IST this morning is still 12 Dec in UTC
    expect(postedLabel('2026-12-12T18:45:00Z', now)).toBe('Today');
  });

  it('says Yesterday for the previous IST day', () => {
    expect(postedLabel('2026-12-12T09:00:00Z', now)).toBe('Yesterday');
    // 23:50 IST last night is 18:20 UTC the same evening
    expect(postedLabel('2026-12-12T18:20:00Z', now)).toBe('Yesterday');
  });

  it('shows the date once it is older, across month and year ends', () => {
    expect(postedLabel('2026-12-05T09:00:00Z', now)).toBe('5 Dec 2026');
    expect(postedLabel('2025-12-31T20:00:00Z', now)).toBe('1 Jan 2026');
  });

  it('finds yesterday across a month boundary', () => {
    expect(postedLabel('2026-11-30T09:00:00Z', new Date('2026-12-01T04:30:00Z'))).toBe('Yesterday');
  });
});
