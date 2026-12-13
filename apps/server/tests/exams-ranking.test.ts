import { describe, expect, it } from 'vitest';
import {
  classStats,
  hasValidPrecision,
  percentOf,
  rankResults,
  sumMarks,
} from '../src/modules/exams/ranking';

const row = (studentId: string, total: number, entered = true) => ({ studentId, total, entered });
const ranks = (rows: ReturnType<typeof rankResults>) => rows.map((r) => [r.studentId, r.rank]);

describe('rankResults', () => {
  it('uses standard competition ranking: ties share a rank and the next rank skips (1,2,2,4)', () => {
    const out = rankResults([row('a', 90), row('b', 80), row('c', 80), row('d', 70)]);
    expect(ranks(out)).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 2],
      ['d', 4],
    ]);
  });

  it('sorts by total descending whatever the input order', () => {
    const out = rankResults([row('d', 70), row('b', 80), row('a', 90), row('c', 80)]);
    expect(ranks(out)).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 2],
      ['d', 4],
    ]);
  });

  it('keeps input order among ties, so callers control the name tie-break', () => {
    const out = rankResults([row('zoe', 50), row('amy', 50), row('mia', 50)]);
    expect(ranks(out)).toEqual([
      ['zoe', 1],
      ['amy', 1],
      ['mia', 1],
    ]);
  });

  it('ranks three-way ties and the gap after them (1,1,1,4)', () => {
    const out = rankResults([row('a', 9), row('b', 9), row('c', 9), row('d', 1)]);
    expect(out.map((r) => r.rank)).toEqual([1, 1, 1, 4]);
  });

  it('puts unranked students last with rank null, in input order', () => {
    const out = rankResults([row('x', 0, false), row('a', 40), row('y', 0, false), row('b', 60)]);
    expect(ranks(out)).toEqual([
      ['b', 1],
      ['a', 2],
      ['x', null],
      ['y', null],
    ]);
  });

  it('ranks a student who really scored zero, and ahead of the unranked', () => {
    const out = rankResults([row('none', 0, false), row('zero', 0), row('top', 5)]);
    expect(ranks(out)).toEqual([
      ['top', 1],
      ['zero', 2],
      ['none', null],
    ]);
  });

  it('leaves everyone unranked when nobody has entered marks', () => {
    const out = rankResults([row('a', 0, false), row('b', 0, false)]);
    expect(out.map((r) => r.rank)).toEqual([null, null]);
  });

  it('handles an empty list', () => {
    expect(rankResults([])).toEqual([]);
  });

  it('ties totals that differ only by floating point drift', () => {
    const out = rankResults([row('a', 0.1 + 0.2), row('b', 0.3), row('c', 0.29)]);
    expect(out.map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it('does not mutate its input and keeps extra fields', () => {
    const input = [
      { ...row('a', 1), name: 'Asha' },
      { ...row('b', 2), name: 'Bela' },
    ];
    const out = rankResults(input);
    expect(input.map((r) => r.studentId)).toEqual(['a', 'b']);
    expect(out[0]).toEqual({ studentId: 'b', total: 2, entered: true, name: 'Bela', rank: 1 });
  });
});

describe('sumMarks', () => {
  it('sums fractional marks without drift', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMarks([0.1, 0.2])).toBe(0.3);
    expect(sumMarks(Array(10).fill(0.1))).toBe(1);
    expect(sumMarks([7.5, 7.5, 12.25])).toBe(27.25);
    expect(sumMarks([33.33, 33.33, 33.34])).toBe(100);
  });

  it('is zero for nothing', () => {
    expect(sumMarks([])).toBe(0);
  });
});

describe('percentOf', () => {
  it('rounds to two decimals', () => {
    expect(percentOf(45, 60)).toBe(75);
    expect(percentOf(1, 3)).toBe(33.33);
    expect(percentOf(2, 3)).toBe(66.67);
    expect(percentOf(7.5, 10)).toBe(75);
    expect(percentOf(0, 100)).toBe(0);
    expect(percentOf(100, 100)).toBe(100);
  });

  it('rounds exact halves up', () => {
    expect(percentOf(1, 32)).toBe(3.13); // 3.125
    expect(percentOf(1, 16)).toBe(6.25);
  });

  it('works from fractional totals', () => {
    expect(percentOf(0.3, 2)).toBe(15);
    expect(percentOf(137.45, 150)).toBe(91.63);
  });
});

describe('hasValidPrecision', () => {
  it('accepts up to two decimals', () => {
    for (const m of [0, 7, 7.5, 7.55, 0.07, 33.33, 99.99]) expect(hasValidPrecision(m)).toBe(true);
  });

  it('rejects finer values', () => {
    for (const m of [7.555, 0.001, 1 / 3]) expect(hasValidPrecision(m)).toBe(false);
  });
});

describe('classStats', () => {
  it('is null when nobody is ranked', () => {
    expect(classStats([])).toEqual({ average: null, highest: null });
  });

  it('averages to two decimals and finds the highest', () => {
    expect(classStats([140, 120, 120])).toEqual({ average: 126.67, highest: 140 });
    expect(classStats([10, 20.5])).toEqual({ average: 15.25, highest: 20.5 });
    expect(classStats([0.1, 0.2])).toEqual({ average: 0.15, highest: 0.2 });
  });
});
