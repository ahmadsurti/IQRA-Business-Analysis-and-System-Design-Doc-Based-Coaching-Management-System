import { describe, expect, it } from 'vitest';
import {
  amountInWords,
  coveredLabels,
  describeAllocation,
  formatInstant,
  receiptFileName,
} from './receiptFormat';

describe('amountInWords', () => {
  it.each([
    [100, 'Rupees One Only'],
    [1900, 'Rupees Nineteen Only'],
    [150000, 'Rupees One Thousand Five Hundred Only'],
    [4200000, 'Rupees Forty Two Thousand Only'],
    [10000100, 'Rupees One Lakh One Only'],
    [12345600, 'Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six Only'],
    [1000000000, 'Rupees One Crore Only'],
  ])('%i paise', (paise, words) => {
    expect(amountInWords(paise)).toBe(words);
  });

  it('spells out paise', () => {
    expect(amountInWords(150050)).toBe('Rupees One Thousand Five Hundred and Fifty Paise Only');
    expect(amountInWords(25)).toBe('Twenty Five Paise Only');
  });
});

describe('describeAllocation', () => {
  const lines = describeAllocation([
    { label: 'Oct 2026', amount: 150000 },
    { label: 'Nov 2026 (part)', amount: 50000 },
    { label: 'Advance (not yet billed)', amount: 20000 },
  ]);

  it('reads the server snapshot labels', () => {
    expect(lines).toEqual([
      { label: 'Oct 2026', amount: 150000, kind: 'full' },
      { label: 'Nov 2026', amount: 50000, kind: 'part' },
      { label: 'Advance', amount: 20000, kind: 'advance' },
    ]);
  });

  it('lists covered months for WhatsApp, without the advance', () => {
    expect(coveredLabels(lines)).toEqual(['Oct 2026', 'Nov 2026 (part)']);
  });
});

describe('receiptFileName', () => {
  it('keeps the receipt number and strips unsafe characters', () => {
    expect(receiptFileName('IQ-0042')).toBe('receipt-IQ-0042.pdf');
    expect(receiptFileName('IQ/42 a')).toBe('receipt-IQ-42-a.pdf');
  });
});

describe('formatInstant', () => {
  it('shows an instant in IST, rolling the date over at midnight IST', () => {
    expect(formatInstant('2026-12-13T10:42:00.000Z')).toBe('13 Dec 2026, 4:12 pm');
    expect(formatInstant('2026-12-13T19:00:00.000Z')).toBe('14 Dec 2026, 12:30 am');
    expect(formatInstant('2026-12-13T06:30:00.000Z')).toBe('13 Dec 2026, 12:00 pm');
  });
});
