import { describe, expect, it } from 'vitest';
import { formatPhone, initials, pluralize } from './format';

describe('format helpers', () => {
  it('takes initials from the first and last word', () => {
    expect(initials('Aarav Kumar Shah')).toBe('AS');
    expect(initials('  priya ')).toBe('P');
    expect(initials('')).toBe('?');
  });
  it('groups ten-digit phone numbers', () => {
    expect(formatPhone('9876543210')).toBe('98765 43210');
    expect(formatPhone(null)).toBe('—');
  });
  it('pluralizes', () => {
    expect(pluralize(1, 'month')).toBe('1 month');
    expect(pluralize(3, 'month')).toBe('3 months');
  });
});
