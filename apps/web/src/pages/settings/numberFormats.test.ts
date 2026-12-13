import { describe, expect, it } from 'vitest';
import { admissionNoPreview, ordinal, receiptNoPreview } from './numberFormats';

describe('receiptNoPreview', () => {
  it('pads the sequence to 5 digits after a dash', () => {
    expect(receiptNoPreview('RCPT', 123)).toBe('RCPT-00123');
    expect(receiptNoPreview('RCPT', 1)).toBe('RCPT-00001');
  });
  it('shows what the server will store: trimmed and upper-cased', () => {
    expect(receiptNoPreview('  iq ', 7)).toBe('IQ-00007');
  });
  it('never truncates a long sequence', () => {
    expect(receiptNoPreview('R1', 123456)).toBe('R1-123456');
  });
});

describe('admissionNoPreview', () => {
  it('pads the sequence to 4 digits with no separator', () => {
    expect(admissionNoPreview('IQ', 42)).toBe('IQ0042');
    expect(admissionNoPreview('iq')).toBe('IQ0042');
  });
});

describe('ordinal', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [28, '28th'],
  ])('%i -> %s', (n, expected) => {
    expect(ordinal(n)).toBe(expected);
  });
});
