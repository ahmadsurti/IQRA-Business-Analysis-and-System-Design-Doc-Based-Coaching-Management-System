import type { AttendanceStatus, RosterEntry } from '@iqra/shared';

/** null = nobody has marked this student yet. */
export type Mark = AttendanceStatus | null;
type Marks = Record<string, Mark>;
type SavedEntry = Pick<RosterEntry, 'studentId' | 'status'>;

/** `saved` is what the server has; `marks` is what is on screen. They differ exactly when there is something to save. */
export interface TakeState {
  saved: Marks;
  marks: Marks;
}

export type TakeAction =
  | { type: 'set'; studentId: string; status: 'P' | 'A' }
  | { type: 'markRestPresent' }
  | { type: 'saved'; students: SavedEntry[] };

export function initTake(students: SavedEntry[]): TakeState {
  const marks = Object.fromEntries(students.map((s) => [s.studentId, s.status]));
  return { saved: marks, marks };
}

export function takeReducer(state: TakeState, action: TakeAction): TakeState {
  switch (action.type) {
    case 'set':
      return state.marks[action.studentId] === action.status
        ? state
        : { ...state, marks: { ...state.marks, [action.studentId]: action.status } };
    // Only fills in students nobody has marked: a saved absence or an absence just tapped is never overwritten,
    // so "mark all present, then tap the absentees" and "tap the absentees, then mark the rest" both work.
    case 'markRestPresent':
      return {
        ...state,
        marks: Object.fromEntries(Object.entries(state.marks).map(([id, m]) => [id, m ?? 'P'])),
      };
    case 'saved':
      return initTake(action.students);
  }
}

export interface Counts {
  present: number;
  absent: number;
  late: number;
  excused: number;
  unmarked: number;
}

export function countMarks(state: TakeState): Counts {
  const counts: Counts = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
  const key = { P: 'present', A: 'absent', L: 'late', E: 'excused' } as const;
  for (const mark of Object.values(state.marks)) counts[mark ? key[mark] : 'unmarked']++;
  return counts;
}

export const changedCount = (state: TakeState): number =>
  Object.entries(state.marks).filter(([id, mark]) => mark !== (state.saved[id] ?? null)).length;

/** Only students somebody marked. Late/Excused marks saved earlier are sent back unchanged. */
export const savePayload = (state: TakeState): { studentId: string; status: AttendanceStatus }[] =>
  Object.entries(state.marks).flatMap(([studentId, status]) =>
    status ? [{ studentId, status }] : [],
  );
