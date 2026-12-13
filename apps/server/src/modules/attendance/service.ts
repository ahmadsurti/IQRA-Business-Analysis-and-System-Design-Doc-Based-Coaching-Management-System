import {
  type AttendanceOverview,
  type AttendanceStatus,
  type AuthUser,
  type attendanceSaveSchema,
  can,
  formatDate,
  type RosterResponse,
  type StudentAttendance,
  todayIST,
} from '@iqra/shared';
import { and, asc, count, eq, getTableColumns, gte, inArray, lte } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, DbLike } from '../../db/client';
import {
  attendanceMarks,
  attendanceSessions,
  batches,
  enrollments,
  students,
  users,
} from '../../db/schema';
import { audit } from '../../lib/audit';
import { badRequest, forbidden, HttpError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { findCurrentYear } from '../academics/current-year';
import { pickContact } from '../students/contact';

export type SaveInput = z.infer<typeof attendanceSaveSchema>;
type Counts = Record<AttendanceStatus, number>;

const LOCK_REASON = {
  future: 'Cannot mark a future date',
  past: 'Only the owner can change past attendance',
} as const;

/**
 * Why a date cannot be edited, or null when it can. Nobody may mark the future; only someone
 * holding `attendance:override` (the owner) may touch a day that has already passed.
 */
export function attendanceLock(
  date: string,
  today: string,
  canOverride: boolean,
): keyof typeof LOCK_REASON | null {
  if (date > today) return 'future';
  return date < today && !canOverride ? 'past' : null;
}

export function tally(statuses: Iterable<AttendanceStatus>): Counts {
  const counts: Counts = { P: 0, A: 0, L: 0, E: 0 };
  for (const status of statuses) counts[status]++;
  return counts;
}

/** Share of countable days attended (present or late), to one decimal. Excused days are ignored. */
export function attendancePercent({ P, A, L }: Counts): number | null {
  const total = P + A + L;
  return total === 0 ? null : Math.round((1000 * (P + L)) / total) / 10;
}

// ---------------------------------------------------------------- roster
const requireBatch = (db: DbLike, id: string) => {
  const batch = db
    .select({ id: batches.id, name: batches.name })
    .from(batches)
    .where(eq(batches.id, id))
    .get();
  if (!batch) throw notFound('Batch not found');
  return batch;
};

/** Who can be marked: active students with an active enrollment in the batch. */
const rosterStudents = (db: DbLike, batchId: string) =>
  db
    .select(getTableColumns(students))
    .from(enrollments)
    .innerJoin(students, eq(students.id, enrollments.studentId))
    .where(
      and(
        eq(enrollments.batchId, batchId),
        eq(enrollments.status, 'active'),
        eq(students.status, 'active'),
      ),
    )
    .orderBy(asc(students.name), asc(students.admissionNo))
    .all();

const findSession = (db: DbLike, batchId: string, date: string, slot: number) =>
  db
    .select({
      id: attendanceSessions.id,
      title: attendanceSessions.title,
      takenByName: users.name,
      updatedAt: attendanceSessions.updatedAt,
    })
    .from(attendanceSessions)
    .leftJoin(users, eq(users.id, attendanceSessions.takenBy))
    .where(
      and(
        eq(attendanceSessions.batchId, batchId),
        eq(attendanceSessions.date, date),
        eq(attendanceSessions.slot, slot),
      ),
    )
    .get() ?? null;

const marksOf = (db: DbLike, sessionId: string) =>
  new Map(
    db
      .select({ studentId: attendanceMarks.studentId, status: attendanceMarks.status })
      .from(attendanceMarks)
      .where(eq(attendanceMarks.sessionId, sessionId))
      .all()
      .map((m) => [m.studentId, m.status] as const),
  );

function buildRoster(
  db: DbLike,
  batch: { id: string; name: string },
  date: string,
  slot: number,
  user: AuthUser,
  today: string,
): RosterResponse {
  const session = findSession(db, batch.id, date, slot);
  const marks = session ? marksOf(db, session.id) : new Map<string, AttendanceStatus>();
  const lock = attendanceLock(date, today, can(user.role, 'attendance:override'));
  return {
    batch,
    date,
    slot,
    session,
    editable: lock === null,
    lockedReason: lock && LOCK_REASON[lock],
    students: rosterStudents(db, batch.id).map((s) => {
      const contact = pickContact(s);
      return {
        studentId: s.id,
        admissionNo: s.admissionNo,
        name: s.name,
        status: marks.get(s.id) ?? null,
        contactName: contact.name,
        contactPhone: contact.phone,
      };
    }),
  };
}

export function getRoster(
  db: DbLike,
  user: AuthUser,
  query: { batchId: string; date: string; slot: number },
  today: string,
): RosterResponse {
  const batch = requireBatch(db, query.batchId);
  return buildRoster(db, batch, query.date, query.slot, user, today);
}

// ---------------------------------------------------------------- save
const invalidMarks = (message: string) =>
  new HttpError(422, 'VALIDATION', message, { marks: message });

export interface SaveResult {
  roster: RosterResponse;
  /** Students newly marked absent on a same-day save: their families get a push. */
  absentToNotify: { id: string; name: string }[];
}

export function saveAttendance(db: Db, input: SaveInput, user: AuthUser, now: Date): SaveResult {
  const today = todayIST(now);
  const { date, slot } = input;
  return db.transaction((tx) => {
    const batch = requireBatch(tx, input.batchId);
    const lock = attendanceLock(date, today, can(user.role, 'attendance:override'));
    if (lock === 'future') throw badRequest(LOCK_REASON.future, 'FUTURE_DATE');
    if (lock === 'past') throw forbidden(LOCK_REASON.past, 'ATTENDANCE_LOCKED');

    const roster = rosterStudents(tx, batch.id);
    const rosterIds = new Set(roster.map((s) => s.id));
    const seen = new Set<string>();
    const duplicated = new Set<string>();
    for (const { studentId } of input.marks)
      (seen.has(studentId) ? duplicated : seen).add(studentId);
    if (duplicated.size > 0) {
      throw invalidMarks(`Each student can only be marked once: ${[...duplicated].join(', ')}`);
    }
    const strangers = [...seen].filter((id) => !rosterIds.has(id));
    if (strangers.length > 0) {
      throw invalidMarks(`Not active in this batch: ${strangers.join(', ')}`);
    }

    const existing = findSession(tx, batch.id, date, slot);
    const before = existing ? marksOf(tx, existing.id) : new Map<string, AttendanceStatus>();
    const at = now.toISOString();
    const sessionId = existing?.id ?? newId();
    if (existing) {
      tx.update(attendanceSessions)
        .set({ title: input.title, takenBy: user.id, updatedAt: at })
        .where(eq(attendanceSessions.id, sessionId))
        .run();
    } else {
      tx.insert(attendanceSessions)
        .values({
          id: sessionId,
          batchId: batch.id,
          date,
          slot,
          title: input.title,
          takenBy: user.id,
          createdAt: at,
          updatedAt: at,
        })
        .run();
    }
    // Replace the roster's marks. A student who has since left the batch keeps their old mark:
    // it is still part of their attendance history and is not editable through this roster.
    tx.delete(attendanceMarks)
      .where(
        and(
          eq(attendanceMarks.sessionId, sessionId),
          inArray(attendanceMarks.studentId, [...rosterIds]),
        ),
      )
      .run();
    tx.insert(attendanceMarks)
      .values(input.marks.map((m) => ({ sessionId, studentId: m.studentId, status: m.status })))
      .run();

    const after = new Map(input.marks.map((m) => [m.studentId, m.status] as const));
    let changed = 0;
    for (const id of rosterIds) if (before.get(id) !== after.get(id)) changed++;
    const past = date < today;
    audit(tx, user, {
      action: past ? 'attendance.overridden' : 'attendance.saved',
      entity: 'attendance_session',
      entityId: sessionId,
      summary: `${past ? 'Changed past attendance' : 'Saved attendance'} for ${batch.name} on ${formatDate(date)}`,
      details: {
        batchId: batch.id,
        batchName: batch.name,
        date,
        slot,
        counts: tally(after.values()),
        changed,
      },
    });

    return {
      roster: buildRoster(tx, batch, date, slot, user, today),
      absentToNotify:
        date === today
          ? roster
              .filter((s) => after.get(s.id) === 'A' && before.get(s.id) !== 'A')
              .map(({ id, name }) => ({ id, name }))
          : [],
    };
  });
}

// ---------------------------------------------------------------- overview
export function getOverview(db: DbLike, date: string): AttendanceOverview {
  const yearId = findCurrentYear(db)?.id;
  if (!yearId) return { date, batches: [] };

  const rows = db
    .select({ id: batches.id, name: batches.name })
    .from(batches)
    .where(and(eq(batches.academicYearId, yearId), eq(batches.active, true)))
    .orderBy(asc(batches.name), asc(batches.id))
    .all();

  // Same definition as the roster, so "marked / studentCount" can actually reach 100%.
  const sizes = new Map(
    db
      .select({ batchId: enrollments.batchId, n: count() })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(eq(enrollments.status, 'active'), eq(students.status, 'active')))
      .groupBy(enrollments.batchId)
      .all()
      .map((r) => [r.batchId, r.n] as const),
  );

  // One row per (batch, status); a session without marks still yields a row (status null).
  const sessionRows = db
    .select({
      batchId: attendanceSessions.batchId,
      status: attendanceMarks.status,
      n: count(attendanceMarks.studentId),
    })
    .from(attendanceSessions)
    .leftJoin(attendanceMarks, eq(attendanceMarks.sessionId, attendanceSessions.id))
    .where(eq(attendanceSessions.date, date))
    .groupBy(attendanceSessions.batchId, attendanceMarks.status)
    .all();

  return {
    date,
    batches: rows.map(({ id, name }) => {
      const mine = sessionRows.filter((r) => r.batchId === id);
      const total = (status: AttendanceStatus) => mine.find((r) => r.status === status)?.n ?? 0;
      return {
        batchId: id,
        name,
        studentCount: sizes.get(id) ?? 0,
        marked: mine.length > 0,
        present: total('P'),
        absent: total('A'),
        late: total('L'),
        excused: total('E'),
      };
    }),
  };
}

// ---------------------------------------------------------------- one student
export function getStudentAttendance(
  db: DbLike,
  studentId: string,
  month: string,
): StudentAttendance {
  const days = db
    .select({
      date: attendanceSessions.date,
      status: attendanceMarks.status,
      batchName: batches.name,
      title: attendanceSessions.title,
    })
    .from(attendanceMarks)
    .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceMarks.sessionId))
    .innerJoin(batches, eq(batches.id, attendanceSessions.batchId))
    .where(
      and(
        eq(attendanceMarks.studentId, studentId),
        gte(attendanceSessions.date, `${month}-01`),
        lte(attendanceSessions.date, `${month}-31`),
      ),
    )
    .orderBy(asc(attendanceSessions.date), asc(attendanceSessions.slot), asc(batches.name))
    .all();
  const counts = tally(days.map((d) => d.status));
  return {
    month,
    days,
    totals: {
      ...counts,
      total: counts.P + counts.A + counts.L,
      percent: attendancePercent(counts),
    },
  };
}
