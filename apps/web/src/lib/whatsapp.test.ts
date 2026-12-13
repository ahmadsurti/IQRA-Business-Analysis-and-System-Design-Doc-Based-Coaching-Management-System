import { describe, expect, it } from 'vitest';
import { waLink, waMessages } from './whatsapp';

describe('waLink', () => {
  it('adds the India country code to ten-digit numbers', () => {
    expect(waLink('98765 43210', 'hi')).toBe('https://wa.me/919876543210?text=hi');
  });
  it('keeps numbers that already carry a country code', () => {
    expect(waLink('+91 98765 43210', 'hi')).toBe('https://wa.me/919876543210?text=hi');
  });
  it('encodes the message', () => {
    expect(waLink('9876543210', 'a b&c\nd')).toContain('text=a%20b%26c%0Ad');
  });
  it('still opens WhatsApp when there is no phone', () => {
    expect(waLink(null, 'hi')).toBe('https://wa.me/?text=hi');
  });
});

describe('waMessages', () => {
  it('builds a fee reminder with amount, months and the UPI hint', () => {
    const text = waMessages.feeReminder({
      parent: 'Mr Shah',
      student: 'Aarav',
      outstanding: 300000,
      overdueMonths: 2,
      oldestOverdueOn: '2026-09-05',
      institute: 'IQRA',
      upiId: 'iqra@upi',
    });
    expect(text).toContain('Dear Mr Shah');
    expect(text).toContain('for 2 months');
    expect(text).toContain('iqra@upi');
    expect(text).toMatch(/3,000/);
  });
  it('falls back to a generic greeting', () => {
    expect(
      waMessages.absent({
        parent: null,
        student: 'Aarav',
        date: '2026-12-14',
        batch: 'Std 10',
        institute: 'IQRA',
      }),
    ).toMatch(/^Dear Parent,/);
  });
  it('says when nothing is due on a receipt', () => {
    expect(
      waMessages.receipt({
        parent: null,
        student: 'Aarav',
        receiptNo: 'R-1',
        amount: 150000,
        paidOn: '2026-12-14',
        coveredLabels: ['Dec 2026'],
        outstanding: 0,
        institute: 'IQRA',
      }),
    ).toContain('No balance due');
  });
});
