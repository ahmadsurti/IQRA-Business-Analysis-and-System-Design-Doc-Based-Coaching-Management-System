import { describe, expect, it } from 'vitest';
import { changedCount, countMarks, initTake, savePayload, takeReducer } from './takeState';

const fresh = () =>
  initTake([
    { studentId: 's1', status: null },
    { studentId: 's2', status: null },
    { studentId: 's3', status: null },
  ]);

describe('take-attendance state', () => {
  it('starts clean: everyone not marked, nothing to save', () => {
    const state = fresh();
    expect(countMarks(state)).toEqual({ present: 0, absent: 0, late: 0, excused: 0, unmarked: 3 });
    expect(changedCount(state)).toBe(0);
    expect(savePayload(state)).toEqual([]);
  });

  it('marks the rest present, then flips one to absent: the 30-second flow', () => {
    let state = takeReducer(fresh(), { type: 'markRestPresent' });
    expect(countMarks(state).present).toBe(3);
    state = takeReducer(state, { type: 'set', studentId: 's2', status: 'A' });
    expect(countMarks(state)).toMatchObject({ present: 2, absent: 1, unmarked: 0 });
    expect(changedCount(state)).toBe(3);
    expect(savePayload(state)).toEqual([
      { studentId: 's1', status: 'P' },
      { studentId: 's2', status: 'A' },
      { studentId: 's3', status: 'P' },
    ]);
  });

  it('never overwrites an absence when marking the rest present', () => {
    let state = takeReducer(fresh(), { type: 'set', studentId: 's1', status: 'A' });
    state = takeReducer(state, { type: 'markRestPresent' });
    expect(countMarks(state)).toMatchObject({ present: 2, absent: 1 });
  });

  it('is clean again when a change is undone', () => {
    let state = initTake([{ studentId: 's1', status: 'P' }]);
    state = takeReducer(state, { type: 'set', studentId: 's1', status: 'A' });
    expect(changedCount(state)).toBe(1);
    state = takeReducer(state, { type: 'set', studentId: 's1', status: 'P' });
    expect(changedCount(state)).toBe(0);
  });

  it('tapping the mark a student already has changes nothing', () => {
    const state = takeReducer(fresh(), { type: 'set', studentId: 's1', status: 'P' });
    expect(takeReducer(state, { type: 'set', studentId: 's1', status: 'P' })).toBe(state);
  });

  it('keeps saved Late and Excused marks and counts them apart from Present', () => {
    const state = initTake([
      { studentId: 's1', status: 'L' },
      { studentId: 's2', status: 'E' },
      { studentId: 's3', status: 'P' },
    ]);
    expect(countMarks(state)).toEqual({ present: 1, absent: 0, late: 1, excused: 1, unmarked: 0 });
    expect(changedCount(state)).toBe(0);
    expect(savePayload(state)).toContainEqual({ studentId: 's1', status: 'L' });
    expect(savePayload(state)).toContainEqual({ studentId: 's2', status: 'E' });
  });

  it('treats the server response after a save as the new clean baseline', () => {
    let state = takeReducer(fresh(), { type: 'markRestPresent' });
    state = takeReducer(state, {
      type: 'saved',
      students: [
        { studentId: 's1', status: 'P' },
        { studentId: 's2', status: 'P' },
        { studentId: 's3', status: 'P' },
      ],
    });
    expect(changedCount(state)).toBe(0);
    expect(countMarks(state).present).toBe(3);
  });
});
