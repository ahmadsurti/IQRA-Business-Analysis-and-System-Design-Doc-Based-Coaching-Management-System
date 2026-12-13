import type { ExamListItem } from '@iqra/shared';

export type ExamGroupId = 'needs-marks' | 'upcoming' | 'published';

export interface ExamGroup {
  id: ExamGroupId;
  title: string;
  hint: string;
  items: ExamListItem[];
}

/**
 * What the person has to do next. A draft held today or earlier (or one that already has marks) needs
 * marks; a draft still in the future is upcoming. `today` is an IST 'YYYY-MM-DD', so plain string
 * comparison is exact.
 */
export const groupOf = (
  exam: Pick<ExamListItem, 'status' | 'heldOn' | 'markedCount'>,
  today: string,
): ExamGroupId =>
  exam.status === 'published'
    ? 'published'
    : exam.heldOn > today && exam.markedCount === 0
      ? 'upcoming'
      : 'needs-marks';

/** Sorts the list into those groups. Empty groups are dropped. */
export function groupExams(items: readonly ExamListItem[], today: string): ExamGroup[] {
  const needsMarks: ExamListItem[] = [];
  const upcoming: ExamListItem[] = [];
  const published: ExamListItem[] = [];
  for (const exam of items) {
    const group = groupOf(exam, today);
    (group === 'published' ? published : group === 'upcoming' ? upcoming : needsMarks).push(exam);
  }
  // The API is newest first; the next exam to happen belongs on top of "Upcoming".
  upcoming.sort((a, b) => a.heldOn.localeCompare(b.heldOn));
  const groups: ExamGroup[] = [
    { id: 'needs-marks', title: 'Needs marks', hint: 'Held, waiting for marks', items: needsMarks },
    { id: 'upcoming', title: 'Upcoming', hint: 'Not held yet', items: upcoming },
    { id: 'published', title: 'Published', hint: 'Families can see these', items: published },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** 0-100, for the thin progress bar on a card: students with every subject entered. */
export const markedPercent = (
  exam: Pick<ExamListItem, 'completeCount' | 'studentCount'>,
): number =>
  exam.studentCount > 0
    ? Math.min(100, Math.round((exam.completeCount / exam.studentCount) * 100))
    : 0;
