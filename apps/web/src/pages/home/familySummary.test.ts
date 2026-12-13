import type { FeeSummary } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import { attendanceLine, feeHeadline, formatPercent } from './familySummary';

const summary = (over: Partial<FeeSummary> = {}): FeeSummary => ({
  totalCharged: 0,
  dueToDate: 0,
  paid: 0,
  outstanding: 0,
  advance: 0,
  paidThrough: null,
  overdueMonths: 0,
  oldestOverdueOn: null,
  nextDue: null,
  ...over,
});

describe('feeHeadline', () => {
  it('leads with the amount due and how long it has been due', () => {
    const f = feeHeadline(
      summary({
        outstanding: 300000,
        overdueMonths: 2,
        oldestOverdueOn: '2026-11-05',
        paidThrough: '2026-09',
      }),
      true,
    );
    expect(f).toEqual({
      tone: 'bad',
      headline: '₹3,000 due',
      detail: 'Since 5 Nov 2026 · 2 months overdue',
      settled: false,
    });
  });

  it('uses the singular for one month and copes with a missing date', () => {
    expect(feeHeadline(summary({ outstanding: 150000, overdueMonths: 1 }), true).detail).toBe(
      '1 month overdue',
    );
    expect(feeHeadline(summary({ outstanding: 150000 }), true).detail).toBeNull();
  });

  it('says paid through the last covered month and stamps it settled', () => {
    const f = feeHeadline(
      summary({
        paidThrough: '2026-10',
        nextDue: { dueOn: '2026-12-05', label: 'Nov 2026', remaining: 150000 },
      }),
      true,
    );
    expect(f.tone).toBe('good');
    expect(f.headline).toBe('Paid through Oct 2026');
    expect(f.detail).toBe('Next: Nov 2026, ₹1,500 due 5 Dec 2026');
    expect(f.settled).toBe(true);
  });

  it('mentions an advance instead of the next charge', () => {
    const f = feeHeadline(summary({ paidThrough: '2027-01', advance: 450000 }), true);
    expect(f.detail).toBe('₹4,500 paid in advance');
  });

  it('has nothing to add once the year is fully paid', () => {
    expect(feeHeadline(summary({ paidThrough: '2027-03' }), true).detail).toBeNull();
  });

  it('is neutral before anything is paid or due', () => {
    const f = feeHeadline(
      summary({ nextDue: { dueOn: '2027-01-05', label: 'Jan 2027', remaining: 120000 } }),
      true,
    );
    expect(f).toMatchObject({ tone: 'neutral', headline: 'Nothing due yet', settled: false });
    expect(f.detail).toBe('Next: Jan 2027, ₹1,200 due 5 Jan 2027');
    expect(feeHeadline(summary(), false).headline).toBe('No fees set up yet');
  });
});

describe('attendanceLine', () => {
  it('lists only the counts that exist', () => {
    expect(attendanceLine({ P: 18, A: 2, L: 1, E: 0, total: 21, percent: 90 })).toBe(
      '18 present · 2 absent · 1 late',
    );
    expect(attendanceLine({ P: 5, A: 0, L: 0, E: 2, total: 5, percent: 100 })).toBe('5 present');
    expect(attendanceLine({ P: 0, A: 0, L: 0, E: 0, total: 0, percent: null })).toBe('');
  });
});

describe('formatPercent', () => {
  it('drops a pointless .0 and keeps one decimal otherwise', () => {
    expect(formatPercent(92)).toBe('92%');
    expect(formatPercent(91.666)).toBe('91.7%');
    expect(formatPercent(0)).toBe('0%');
  });
});
