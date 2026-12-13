import type { ExamDetail, ExamSubject } from '@iqra/shared';
import { formatMarks } from './resultsView';

/**
 * What is typed into one box. Kept as text (not a number) so "", "0", "7." and "absent" stay distinct
 * while someone is typing: an empty box means "not marked yet", 0 is a real score, Absent is its own state.
 */
export interface CellDraft {
  text: string;
  absent: boolean;
}
/** Keyed by cellKey(studentId, subjectId). A missing key is an empty box. */
export type Grid = Record<string, CellDraft>;

/** `saved` is what the server holds; `draft` is what is on screen. They differ exactly when there is something to save. */
export interface MarksState {
  saved: Grid;
  draft: Grid;
}

export const cellKey = (studentId: string, subjectId: string): string =>
  `${studentId}:${subjectId}`;

const EMPTY: CellDraft = { text: '', absent: false };
export const cellOf = (grid: Grid, key: string): CellDraft => grid[key] ?? EMPTY;

export function gridFromDetail({ students }: ExamDetail): Grid {
  const grid: Grid = {};
  for (const student of students) {
    for (const [subjectId, cell] of Object.entries(student.marks)) {
      grid[cellKey(student.studentId, subjectId)] = {
        text: cell.absent || cell.marks === null ? '' : String(cell.marks),
        absent: cell.absent,
      };
    }
  }
  return grid;
}

export const initMarks = (detail: ExamDetail): MarksState => {
  const grid = gridFromDetail(detail);
  return { saved: grid, draft: grid };
};

export type MarksAction =
  | { type: 'type'; key: string; text: string }
  | { type: 'absent'; key: string; absent: boolean }
  | { type: 'saved'; grid: Grid };

export function marksReducer(state: MarksState, action: MarksAction): MarksState {
  switch (action.type) {
    case 'type':
      return {
        ...state,
        draft: { ...state.draft, [action.key]: { text: action.text, absent: false } },
      };
    // Absent means no marks, so ticking it clears the box; un-ticking leaves it empty to be filled in.
    case 'absent':
      return {
        ...state,
        draft: { ...state.draft, [action.key]: { text: '', absent: action.absent } },
      };
    case 'saved':
      return { saved: action.grid, draft: action.grid };
  }
}

// ---------------------------------------------------------------- one box
/** Marks are digits with at most two decimals. A trailing dot ("7.") is fine while typing. */
const MARKS_PATTERN = /^(\d+\.?\d{0,2}|\.\d{1,2})$/;

/** Keeps a numeric box numeric: digits and a decimal point (or the comma some phone keyboards show). */
export const sanitizeMarksText = (text: string): string => text.replace(/[^\d.,]/g, '');

const normalise = (text: string) => text.trim().replace(',', '.');

export type Parsed =
  | { kind: 'empty' }
  | { kind: 'absent' }
  | { kind: 'marks'; marks: number }
  | { kind: 'invalid'; message: string };

export function parseCell(cell: CellDraft, max: number): Parsed {
  if (cell.absent) return { kind: 'absent' };
  const text = normalise(cell.text);
  if (text === '') return { kind: 'empty' };
  if (!MARKS_PATTERN.test(text)) {
    return {
      kind: 'invalid',
      message: /^\d*\.\d{3,}$/.test(text)
        ? 'Use at most 2 decimal places'
        : 'Enter marks like 17 or 17.5',
    };
  }
  const marks = Number(text);
  return marks > max
    ? { kind: 'invalid', message: `Maximum is ${formatMarks(max)}` }
    : { kind: 'marks', marks };
}

/** "07", "7." and "7" are the same mark, so retyping a saved value is not a change. */
const canonical = (cell: CellDraft): string => {
  if (cell.absent) return 'absent';
  const text = normalise(cell.text);
  if (text === '') return '';
  const n = Number(text);
  return Number.isNaN(n) ? `?${text}` : String(n);
};
const sameCell = (a: CellDraft, b: CellDraft) => canonical(a) === canonical(b);

// ---------------------------------------------------------------- one student
export type RowStatus = 'done' | 'partial' | 'empty' | 'invalid';

export interface RowSummary {
  status: RowStatus;
  /** Subjects with a mark or an Absent. */
  entered: number;
  total: number;
}

export function rowSummary(
  studentId: string,
  subjects: readonly ExamSubject[],
  draft: Grid,
): RowSummary {
  let entered = 0;
  let invalid = false;
  for (const subject of subjects) {
    const parsed = parseCell(cellOf(draft, cellKey(studentId, subject.id)), subject.maxMarks);
    if (parsed.kind === 'invalid') invalid = true;
    else if (parsed.kind !== 'empty') entered++;
  }
  const total = subjects.length;
  const status = invalid
    ? 'invalid'
    : entered === total
      ? 'done'
      : entered === 0
        ? 'empty'
        : 'partial';
  return { status, entered, total };
}

// ---------------------------------------------------------------- the whole grid
export interface Progress {
  students: number;
  /** Every subject has a mark or Absent. */
  done: number;
  /** Some subjects entered, some still empty. */
  partial: number;
  empty: number;
  invalid: number;
}

export function progress(detail: ExamDetail, draft: Grid): Progress {
  const counts: Progress = {
    students: detail.students.length,
    done: 0,
    partial: 0,
    empty: 0,
    invalid: 0,
  };
  for (const student of detail.students) {
    counts[rowSummary(student.studentId, detail.subjects, draft).status]++;
  }
  return counts;
}

/** One entry of the save request (marksSaveSchema). `marks: null, absent: false` clears the box. */
export interface MarkEntry {
  examSubjectId: string;
  studentId: string;
  marks: number | null;
  absent: boolean;
}

export interface Pending {
  /** Only the boxes that differ from the server, so two people entering different boxes never overwrite each other. */
  entries: MarkEntry[];
  /** Changed boxes that cannot be saved yet (over the maximum, not a number). */
  invalid: number;
  /** Students whose boxes changed: who a published exam will notify. */
  students: number;
  dirty: boolean;
}

export function pending(detail: ExamDetail, { saved, draft }: MarksState): Pending {
  const entries: MarkEntry[] = [];
  const touched = new Set<string>();
  let invalid = 0;
  for (const student of detail.students) {
    for (const subject of detail.subjects) {
      const key = cellKey(student.studentId, subject.id);
      const cell = cellOf(draft, key);
      if (sameCell(cell, cellOf(saved, key))) continue;
      touched.add(student.studentId);
      const parsed = parseCell(cell, subject.maxMarks);
      if (parsed.kind === 'invalid') {
        invalid++;
        continue;
      }
      entries.push({
        examSubjectId: subject.id,
        studentId: student.studentId,
        marks: parsed.kind === 'marks' ? parsed.marks : null,
        absent: parsed.kind === 'absent',
      });
    }
  }
  return { entries, invalid, students: touched.size, dirty: touched.size > 0 };
}
