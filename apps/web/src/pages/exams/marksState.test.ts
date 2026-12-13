import type { ExamDetail } from '@iqra/shared';
import { describe, expect, it } from 'vitest';
import {
  cellKey,
  initMarks,
  type MarksAction,
  type MarksState,
  marksReducer,
  parseCell,
  pending,
  progress,
  rowSummary,
  sanitizeMarksText,
} from './marksState';

const subjects = [
  { id: 'maths', name: 'Maths', maxMarks: 40 },
  { id: 'sci', name: 'Science', maxMarks: 50 },
];
const detail = (marks: ExamDetail['students'][number]['marks'] = {}): ExamDetail => ({
  exam: {
    id: 'e1',
    title: 'Unit Test 1',
    heldOn: '2026-12-10',
    batchId: 'b1',
    batchName: 'Std 9',
    status: 'draft',
    subjectCount: 2,
    maxTotal: 90,
    markedCount: 0,
    completeCount: 0,
    studentCount: 3,
  },
  subjects,
  students: [
    { studentId: 'a', admissionNo: 'IQ1', name: 'Aarav', marks },
    { studentId: 'b', admissionNo: 'IQ2', name: 'Diya', marks: {} },
    { studentId: 'c', admissionNo: 'IQ3', name: 'Kabir', marks: {} },
  ],
});

const run = (state: MarksState, ...actions: MarksAction[]) => actions.reduce(marksReducer, state);
const type = (student: string, subject: string, text: string): MarksAction => ({
  type: 'type',
  key: cellKey(student, subject),
  text,
});
const absent = (student: string, subject: string, on = true): MarksAction => ({
  type: 'absent',
  key: cellKey(student, subject),
  absent: on,
});

describe('parseCell: empty, zero and absent are three different things', () => {
  it('treats an empty or blank box as not marked yet', () => {
    expect(parseCell({ text: '', absent: false }, 40)).toEqual({ kind: 'empty' });
    expect(parseCell({ text: '  ', absent: false }, 40)).toEqual({ kind: 'empty' });
  });

  it('treats 0 as a real score', () => {
    expect(parseCell({ text: '0', absent: false }, 40)).toEqual({ kind: 'marks', marks: 0 });
  });

  it('treats Absent as its own state, whatever text is left in the box', () => {
    expect(parseCell({ text: '', absent: true }, 40)).toEqual({ kind: 'absent' });
    expect(parseCell({ text: '12', absent: true }, 40)).toEqual({ kind: 'absent' });
  });

  it('accepts whole and half marks, a comma, and a trailing dot while typing', () => {
    expect(parseCell({ text: '17.5', absent: false }, 40)).toEqual({ kind: 'marks', marks: 17.5 });
    expect(parseCell({ text: '17,5', absent: false }, 40)).toEqual({ kind: 'marks', marks: 17.5 });
    expect(parseCell({ text: '17.', absent: false }, 40)).toEqual({ kind: 'marks', marks: 17 });
    expect(parseCell({ text: '.5', absent: false }, 40)).toEqual({ kind: 'marks', marks: 0.5 });
  });

  it('allows exactly the maximum and rejects one hair above it, naming the limit', () => {
    expect(parseCell({ text: '40', absent: false }, 40)).toEqual({ kind: 'marks', marks: 40 });
    expect(parseCell({ text: '40.5', absent: false }, 40)).toEqual({
      kind: 'invalid',
      message: 'Maximum is 40',
    });
  });

  it('rejects more than two decimals and things that are not numbers', () => {
    expect(parseCell({ text: '7.555', absent: false }, 40)).toMatchObject({
      kind: 'invalid',
      message: 'Use at most 2 decimal places',
    });
    expect(parseCell({ text: '1.2.3', absent: false }, 40).kind).toBe('invalid');
    expect(parseCell({ text: '.', absent: false }, 40).kind).toBe('invalid');
  });
});

describe('sanitizeMarksText', () => {
  it('keeps digits and the decimal separators only', () => {
    expect(sanitizeMarksText('1a7.5 ')).toBe('17.5');
    expect(sanitizeMarksText('-3')).toBe('3');
  });
});

describe('marksReducer', () => {
  it('seeds from the server: marks as text, absent as a flag, untouched boxes empty', () => {
    const state = initMarks(
      detail({ maths: { marks: 17.5, absent: false }, sci: { marks: null, absent: true } }),
    );
    expect(state.draft[cellKey('a', 'maths')]).toEqual({ text: '17.5', absent: false });
    expect(state.draft[cellKey('a', 'sci')]).toEqual({ text: '', absent: true });
    expect(state.draft[cellKey('b', 'maths')]).toBeUndefined();
  });

  it('ticking Absent clears the box and un-ticking leaves it empty', () => {
    const start = initMarks(detail());
    const typed = run(start, type('a', 'maths', '30'));
    const ticked = run(typed, absent('a', 'maths'));
    expect(ticked.draft[cellKey('a', 'maths')]).toEqual({ text: '', absent: true });
    expect(run(ticked, absent('a', 'maths', false)).draft[cellKey('a', 'maths')]).toEqual({
      text: '',
      absent: false,
    });
  });

  it('typing into a box takes it out of Absent', () => {
    const state = run(initMarks(detail()), absent('a', 'maths'), type('a', 'maths', '5'));
    expect(state.draft[cellKey('a', 'maths')]).toEqual({ text: '5', absent: false });
  });

  it('"saved" makes the new server grid both the baseline and the draft', () => {
    const typed = run(initMarks(detail()), type('a', 'maths', '30'));
    const server = initMarks(detail({ maths: { marks: 30, absent: false } })).saved;
    const state = run(typed, { type: 'saved', grid: server });
    expect(state.saved).toBe(server);
    expect(state.draft).toBe(server);
  });
});

describe('pending: dirty tracking and the save payload', () => {
  it('is clean until something differs from the server', () => {
    const d = detail({ maths: { marks: 17.5, absent: false } });
    const state = initMarks(d);
    expect(pending(d, state)).toMatchObject({ dirty: false, entries: [], invalid: 0 });
  });

  it('retyping a saved value in another spelling is not a change', () => {
    const d = detail({ maths: { marks: 17.5, absent: false } });
    const state = run(initMarks(d), type('a', 'maths', '17.50'), type('a', 'sci', ''));
    expect(pending(d, state).dirty).toBe(false);
  });

  it('sends only the changed boxes, in the shape of marksSaveSchema', () => {
    const d = detail();
    const state = run(
      initMarks(d),
      type('a', 'maths', '38'),
      type('a', 'sci', '0'),
      absent('b', 'maths'),
    );
    const { entries, dirty, students } = pending(d, state);
    expect(dirty).toBe(true);
    expect(students).toBe(2);
    expect(entries).toEqual([
      { examSubjectId: 'maths', studentId: 'a', marks: 38, absent: false },
      { examSubjectId: 'sci', studentId: 'a', marks: 0, absent: false },
      { examSubjectId: 'maths', studentId: 'b', marks: null, absent: true },
    ]);
  });

  it('clearing a saved box sends marks null and absent false, which the server reads as "clear it"', () => {
    const d = detail({ maths: { marks: 12, absent: false }, sci: { marks: null, absent: true } });
    const state = run(initMarks(d), type('a', 'maths', ''), absent('a', 'sci', false));
    expect(pending(d, state).entries).toEqual([
      { examSubjectId: 'maths', studentId: 'a', marks: null, absent: false },
      { examSubjectId: 'sci', studentId: 'a', marks: null, absent: false },
    ]);
  });

  it('counts an over-maximum box as invalid and keeps it out of the payload', () => {
    const d = detail();
    const state = run(initMarks(d), type('a', 'maths', '41'), type('a', 'sci', '49'));
    const result = pending(d, state);
    expect(result.invalid).toBe(1);
    expect(result.dirty).toBe(true);
    expect(result.entries).toEqual([
      { examSubjectId: 'sci', studentId: 'a', marks: 49, absent: false },
    ]);
  });
});

describe('completeness', () => {
  it('classifies a student as done, partly filled, not started or needing attention', () => {
    const d = detail();
    const state = run(
      initMarks(d),
      type('a', 'maths', '30'),
      absent('a', 'sci'), // done: a mark and an absence
      type('b', 'maths', '0'), // partial: a real zero counts as entered
      type('c', 'maths', '99'), // invalid
    );
    expect(rowSummary('a', subjects, state.draft)).toEqual({
      status: 'done',
      entered: 2,
      total: 2,
    });
    expect(rowSummary('b', subjects, state.draft)).toEqual({
      status: 'partial',
      entered: 1,
      total: 2,
    });
    expect(rowSummary('c', subjects, state.draft).status).toBe('invalid');
    expect(rowSummary('nobody', subjects, state.draft).status).toBe('empty');
  });

  it('counts the whole grid for the "12 of 20 done" counter', () => {
    const d = detail();
    const state = run(
      initMarks(d),
      type('a', 'maths', '30'),
      type('a', 'sci', '40'),
      type('b', 'maths', '10'),
    );
    expect(progress(d, state.draft)).toEqual({
      students: 3,
      done: 1,
      partial: 1,
      empty: 1,
      invalid: 0,
    });
  });
});
