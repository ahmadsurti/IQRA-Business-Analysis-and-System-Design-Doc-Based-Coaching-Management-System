import { describe, expect, it } from 'vitest';
import { firstName, greeting, todayLabel } from './greeting';

// Local-time constructors: the greeting follows the clock on the person's phone.
const at = (hour: number, minute = 0) => new Date(2026, 11, 13, hour, minute);

describe('greeting', () => {
  it.each([
    [0, 'Hello'],
    [4, 'Hello'],
    [5, 'Good morning'],
    [11, 'Good morning'],
    [12, 'Good afternoon'],
    [16, 'Good afternoon'],
    [17, 'Good evening'],
    [23, 'Good evening'],
  ])('at %i:00 says "%s"', (hour, expected) => {
    expect(greeting(at(hour))).toBe(expected);
  });

  it('does not flip a minute before the boundary', () => {
    expect(greeting(at(11, 59))).toBe('Good morning');
    expect(greeting(at(12, 0))).toBe('Good afternoon');
  });
});

describe('firstName', () => {
  it('takes the first word and tolerates stray spaces', () => {
    expect(firstName('  Ahmad  Raza ')).toBe('Ahmad');
    expect(firstName('Meera')).toBe('Meera');
  });
  it('falls back to the whole value when it is blank', () => {
    expect(firstName('')).toBe('');
  });
});

describe('todayLabel', () => {
  it('names the weekday and date in IST', () => {
    expect(todayLabel(new Date('2026-12-13T05:00:00Z'))).toBe('Sunday, 13 Dec 2026');
  });
  it('rolls over at IST midnight, not UTC midnight', () => {
    // 19:00 UTC on the 13th is already 00:30 on the 14th in India.
    expect(todayLabel(new Date('2026-12-13T19:00:00Z'))).toBe('Monday, 14 Dec 2026');
  });
});
