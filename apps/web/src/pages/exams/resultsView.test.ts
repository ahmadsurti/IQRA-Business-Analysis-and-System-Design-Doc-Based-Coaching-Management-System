import { describe, expect, it } from 'vitest';
import {
  describeSeries,
  formatMarks,
  formatPercent,
  markText,
  percentOfMax,
  rankLabel,
  sparklineCoords,
  summarize,
  tiedRanks,
  toneOf,
  toppers,
  trendText,
} from './resultsView';

describe('display formatting', () => {
  it('shows marks without trailing zeros', () => {
    expect(formatMarks(40)).toBe('40');
    expect(formatMarks(17.5)).toBe('17.5');
    expect(formatMarks(0)).toBe('0');
  });

  it('shows percentages to one decimal, and a dash when there is none', () => {
    expect(formatPercent(86.667)).toBe('86.7%');
    expect(formatPercent(100)).toBe('100%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(null)).toBe('—');
  });

  it('words the rank, including students nobody ranked', () => {
    expect(rankLabel(3, 24)).toBe('3 of 24');
    expect(rankLabel(null, 24)).toBe('Not ranked');
  });

  it('tells a zero from an absence from a box nobody filled', () => {
    expect(markText({ marks: 0, absent: false })).toBe('0');
    expect(markText({ marks: null, absent: true })).toBe('Absent');
    expect(markText({ marks: null, absent: false })).toBe('—');
  });
});

describe('ties and toppers', () => {
  const rows = [
    { rank: 1, name: 'Aarav' },
    { rank: 2, name: 'Diya' },
    { rank: 2, name: 'Esha' },
    { rank: 4, name: 'Kabir' },
    { rank: null, name: 'Meera' },
    { rank: null, name: 'Nikhil' },
  ];

  it('finds the shared ranks of 1, 2, 2, 4 and ignores unranked students', () => {
    expect([...tiedRanks(rows)]).toEqual([2]);
  });

  it('lists everyone who shares first place', () => {
    expect(toppers(rows)).toEqual(['Aarav']);
    expect(
      toppers([
        { rank: 1, name: 'A' },
        { rank: 1, name: 'B' },
        { rank: 3, name: 'C' },
      ]),
    ).toEqual(['A', 'B']);
    expect(toppers([])).toEqual([]);
  });
});

describe('percent and tone', () => {
  it('computes a share of the maximum, clamped, and survives a zero maximum', () => {
    expect(percentOfMax(38, 40)).toBe(95);
    expect(percentOfMax(50, 40)).toBe(100);
    expect(percentOfMax(5, 0)).toBe(0);
  });

  it('colours by band: strong from 60, passing from 35, below that needs attention', () => {
    expect(toneOf(60)).toBe('good');
    expect(toneOf(59.9)).toBe('warn');
    expect(toneOf(35)).toBe('warn');
    expect(toneOf(34.9)).toBe('bad');
  });
});

describe('summarize', () => {
  it('averages the exams, compares the latest with the one before and returns oldest to newest', () => {
    const s = summarize([{ percent: 84 }, { percent: 78 }, { percent: 72 }, { percent: 70 }]);
    expect(s).toEqual({ exams: 4, average: 76, delta: 6, series: [70, 72, 78, 84] });
  });

  it('skips exams with no percentage and has no trend with a single exam', () => {
    expect(summarize([{ percent: null }, { percent: 81.25 }])).toEqual({
      exams: 1,
      average: 81.3,
      delta: null,
      series: [81.25],
    });
  });

  it('has nothing to say when every exam is empty', () => {
    expect(summarize([])).toBeNull();
    expect(summarize([{ percent: null }])).toBeNull();
  });

  it('keeps only the last eight exams for the chart but averages all of them', () => {
    const results = Array.from({ length: 10 }, (_, i) => ({ percent: 100 - i * 10 }));
    const s = summarize(results);
    expect(s?.series).toHaveLength(8);
    expect(s?.series.at(-1)).toBe(100);
    expect(s?.exams).toBe(10);
  });
});

describe('trend wording', () => {
  it('says up, down or the same in plain words', () => {
    expect(trendText(6)).toBe('Up 6 points since the last exam');
    expect(trendText(1)).toBe('Up 1 point since the last exam');
    expect(trendText(-2.5)).toBe('Down 2.5 points since the last exam');
    expect(trendText(0)).toBe('Same as the last exam');
  });

  it('gives a screen reader every value the sparkline draws', () => {
    expect(describeSeries([70, 72.5, 84])).toBe(
      'Percentage in each exam, oldest to newest: 70%, 72.5%, 84%',
    );
  });
});

describe('sparklineCoords', () => {
  it('maps 0-100% onto the height, newest on the right', () => {
    expect(sparklineCoords([0, 100], 100, 40, 4)).toEqual([
      [4, 36],
      [96, 4],
    ]);
  });

  it('centres a single point', () => {
    expect(sparklineCoords([50], 100, 40, 4)).toEqual([[50, 20]]);
  });
});
