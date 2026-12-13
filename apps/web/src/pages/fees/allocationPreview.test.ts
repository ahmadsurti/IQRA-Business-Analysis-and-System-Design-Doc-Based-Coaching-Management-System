import { describe, expect, it } from 'vitest';
import { previewAllocation, quickAmounts } from './allocationPreview';

const line = (label: string, remaining: number, period: string | null = label) => ({
  label,
  remaining,
  period,
});
const FEE = 150000;

describe('previewAllocation', () => {
  const lines = [line('Oct 2026', FEE), line('Nov 2026', FEE), line('Dec 2026', FEE)];

  it('covers exactly one month', () => {
    expect(previewAllocation(lines, FEE)).toEqual({
      items: [{ label: 'Oct 2026', applied: FEE, left: 0 }],
      advance: 0,
    });
  });

  it('fills the oldest month first and leaves the next part-paid', () => {
    const p = previewAllocation(lines, FEE + 50000);
    expect(p.items).toEqual([
      { label: 'Oct 2026', applied: FEE, left: 0 },
      { label: 'Nov 2026', applied: 50000, left: 100000 },
    ]);
    expect(p.advance).toBe(0);
  });

  it('finishes a part-paid month before touching the next one', () => {
    const p = previewAllocation([line('Oct 2026', 40000), line('Nov 2026', FEE)], 90000);
    expect(p.items).toEqual([
      { label: 'Oct 2026', applied: 40000, left: 0 },
      { label: 'Nov 2026', applied: 50000, left: 100000 },
    ]);
  });

  it('skips lines that are already paid', () => {
    const p = previewAllocation([line('Sep 2026', 0), line('Oct 2026', FEE)], 50000);
    expect(p.items).toEqual([{ label: 'Oct 2026', applied: 50000, left: 100000 }]);
  });

  it('turns money beyond every charge into advance', () => {
    const p = previewAllocation(lines, FEE * 3 + 50000);
    expect(p.items).toHaveLength(3);
    expect(p.items.every((i) => i.left === 0)).toBe(true);
    expect(p.advance).toBe(50000);
  });

  it('treats everything as advance when nothing is outstanding', () => {
    expect(previewAllocation([line('Oct 2026', 0)], 70000)).toEqual({ items: [], advance: 70000 });
    expect(previewAllocation([], 70000)).toEqual({ items: [], advance: 70000 });
  });

  it('shows nothing for a zero, negative or invalid amount', () => {
    for (const amount of [0, -100, Number.NaN]) {
      expect(previewAllocation(lines, amount)).toEqual({ items: [], advance: 0 });
    }
  });

  it('always accounts for every paisa', () => {
    for (const amount of [1, 99, 150000, 150001, 449999, 450000, 1000000]) {
      const p = previewAllocation(lines, amount);
      expect(p.items.reduce((s, i) => s + i.applied, 0) + p.advance).toBe(amount);
    }
  });
});

describe('quickAmounts', () => {
  const lines = [
    line('Oct 2026', FEE),
    line('Nov 2026', FEE),
    line('Dec 2026', FEE),
    line('Jan 2027', FEE),
  ];

  it('offers months, full dues and the rest of the year, ascending', () => {
    // Oct and Nov are due now (3000); Dec and Jan are still to come.
    const q = quickAmounts(lines, FEE * 2);
    expect(q.map((c) => [c.label, c.amount])).toEqual([
      ['1 month', FEE],
      ['Full dues', FEE * 2],
      ['Rest of year', FEE * 4],
    ]);
  });

  it('prefers "Full dues" over "2 months" when they are the same amount', () => {
    const q = quickAmounts(lines, FEE * 2);
    expect(q.find((c) => c.label === '2 months')).toBeUndefined();
  });

  it('offers month shortcuts when nothing is due yet', () => {
    const q = quickAmounts(lines, 0);
    expect(q.map((c) => c.label)).toEqual(['1 month', '2 months', 'Rest of year']);
  });

  it('uses the part-paid remainder for "1 month"', () => {
    const q = quickAmounts([line('Oct 2026', 40000), line('Nov 2026', FEE)], 40000);
    expect(q[0]).toMatchObject({ label: 'Full dues', amount: 40000 });
  });

  it('does not call a one-off charge a month', () => {
    const q = quickAmounts([line('Books', 50000, null), line('Oct 2026', FEE)], 0);
    expect(q.map((c) => c.label)).toEqual(['Up to Books', 'Rest of year']);
  });

  it('is empty when everything is paid', () => {
    expect(quickAmounts([line('Oct 2026', 0)], 0)).toEqual([]);
    expect(quickAmounts([], 0)).toEqual([]);
  });
});
