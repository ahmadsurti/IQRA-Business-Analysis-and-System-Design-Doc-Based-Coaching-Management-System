import type { ExamListItem } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import { groupExams, markedPercent } from './examGroups';

const exam = (over: Partial<ExamListItem> & Pick<ExamListItem, 'id'>): ExamListItem => ({
  title: over.id,
  heldOn: '2026-12-01',
  batchId: 'b1',
  batchName: 'Std 9',
  status: 'draft',
  subjectCount: 3,
  maxTotal: 150,
  markedCount: 0,
  completeCount: 0,
  studentCount: 20,
  ...over,
});

const TODAY = '2026-12-13';

describe('groupExams', () => {
  it('puts held drafts under "Needs marks", future drafts under "Upcoming" and published ones last', () => {
    const groups = groupExams(
      [
        exam({ id: 'held' }),
        exam({ id: 'future', heldOn: '2026-12-20' }),
        exam({ id: 'done', status: 'published', markedCount: 20 }),
        exam({ id: 'today', heldOn: TODAY }),
      ],
      TODAY,
    );
    expect(groups.map((g) => [g.id, g.items.map((e) => e.id)])).toEqual([
      ['needs-marks', ['held', 'today']],
      ['upcoming', ['future']],
      ['published', ['done']],
    ]);
  });

  it('treats a future draft that already has marks as work in progress, not upcoming', () => {
    const groups = groupExams([exam({ id: 'early', heldOn: '2026-12-20', markedCount: 4 })], TODAY);
    expect(groups.map((g) => g.id)).toEqual(['needs-marks']);
  });

  it('lists the next exam to happen first in "Upcoming"', () => {
    const groups = groupExams(
      [exam({ id: 'later', heldOn: '2027-01-20' }), exam({ id: 'sooner', heldOn: '2026-12-15' })],
      TODAY,
    );
    expect(groups[0]?.items.map((e) => e.id)).toEqual(['sooner', 'later']);
  });

  it('keeps the API order (newest first) inside the other groups and drops empty groups', () => {
    const groups = groupExams(
      [
        exam({ id: 'new', status: 'published', heldOn: '2026-12-10' }),
        exam({ id: 'old', status: 'published', heldOn: '2026-11-01' }),
      ],
      TODAY,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items.map((e) => e.id)).toEqual(['new', 'old']);
  });

  it('returns nothing for an empty list', () => {
    expect(groupExams([], TODAY)).toEqual([]);
  });
});

describe('markedPercent', () => {
  it('is the share of the roster with every subject entered, and safe for an empty batch', () => {
    expect(markedPercent({ completeCount: 12, studentCount: 20 })).toBe(60);
    expect(markedPercent({ completeCount: 0, studentCount: 0 })).toBe(0);
  });
});
