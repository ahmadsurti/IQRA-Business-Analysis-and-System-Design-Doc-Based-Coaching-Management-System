import type { DuesRow } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import { batchNames, overdueText, visibleDues } from './duesView';

const row = (over: Partial<DuesRow> & Pick<DuesRow, 'name'>): DuesRow => ({
  studentId: over.name,
  admissionNo: `IQ-${over.name}`,
  batches: ['Class 8'],
  outstanding: 150000,
  overdueMonths: 1,
  oldestOverdueOn: '2026-11-05',
  paidThrough: null,
  advance: 0,
  contactName: null,
  contactPhone: null,
  ...over,
});

const rows = [
  row({ name: 'Asha', outstanding: 300000, overdueMonths: 2, oldestOverdueOn: '2026-10-05' }),
  row({ name: 'Bilal', outstanding: 900000, overdueMonths: 3, oldestOverdueOn: '2026-09-05' }),
  row({ name: 'Chetan', outstanding: 150000, overdueMonths: 0, oldestOverdueOn: null }),
  row({ name: 'Deepa', batches: ['Class 10'], outstanding: 150000 }),
];
const names = (r: DuesRow[]) => r.map((x) => x.name);
const all = { sort: 'oldest', batch: '', q: '' } as const;

describe('visibleDues', () => {
  it('puts the longest-overdue first by default and not-yet-overdue last', () => {
    expect(names(visibleDues(rows, all))).toEqual(['Bilal', 'Asha', 'Deepa', 'Chetan']);
  });

  it('sorts by amount, then name', () => {
    expect(names(visibleDues(rows, { ...all, sort: 'amount' }))).toEqual([
      'Bilal',
      'Asha',
      'Chetan',
      'Deepa',
    ]);
  });

  it('filters by batch', () => {
    expect(names(visibleDues(rows, { ...all, batch: 'Class 10' }))).toEqual(['Deepa']);
  });

  it('matches name or admission number, ignoring case and spaces around', () => {
    expect(names(visibleDues(rows, { ...all, q: '  ASH ' }))).toEqual(['Asha']);
    expect(names(visibleDues(rows, { ...all, q: 'iq-chet' }))).toEqual(['Chetan']);
  });

  it('combines filters and never mutates its input', () => {
    const copy = [...rows];
    expect(
      visibleDues(rows, { sort: 'amount', batch: 'Class 8', q: 'a' }).map((r) => r.name),
    ).toEqual(['Bilal', 'Asha', 'Chetan']);
    expect(rows).toEqual(copy);
  });

  it('returns nothing when nothing matches', () => {
    expect(visibleDues(rows, { ...all, q: 'zzz' })).toEqual([]);
  });
});

describe('batchNames', () => {
  it('lists each batch once, sorted', () => {
    expect(batchNames([...rows, row({ name: 'Esha', batches: ['Class 8', 'Class 10'] })])).toEqual([
      'Class 10',
      'Class 8',
    ]);
  });
});

describe('overdueText', () => {
  it('counts overdue months', () => {
    expect(overdueText({ overdueMonths: 1 })).toBe('1 month overdue');
    expect(overdueText({ overdueMonths: 3 })).toBe('3 months overdue');
  });
  it('says "Due now" when nothing is overdue yet', () => {
    expect(overdueText({ overdueMonths: 0 })).toBe('Due now');
  });
});
