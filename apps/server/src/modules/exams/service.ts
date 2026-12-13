import type {
  ExamDetail,
  ExamListItem,
  ExamResults,
  ExamSubject,
  examSchema,
  marksSaveSchema,
  StudentResult,
} from '@iqra/shared';
import { and, asc, count, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, DbLike } from '../../db/client';
import { batches, enrollments, examMarks, examSubjects, exams, students } from '../../db/schema';
import { type AuditActor, audit } from '../../lib/audit';
import { conflict, HttpError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { classStats, hasValidPrecision, percentOf, rankResults, sumMarks } from './ranking';

export type ExamInput = z.infer<typeof examSchema>;
export type MarkEntry = z.infer<typeof marksSaveSchema>['entries'][number];

interface Person {
  studentId: string;
  admissionNo: string;
  name: string;
}
interface Cell {
  marks: number | null;
  absent: boolean;
}

const validationError = (field: string, message: string) =>
  new HttpError(422, 'VALIDATION', message, { [field]: message });

// ---------------------------------------------------------------- loading
const personColumns = {
  studentId: students.id,
  admissionNo: students.admissionNo,
  name: students.name,
};
const byName = [sql`${students.name} collate nocase`, students.admissionNo];

/** Active students with an active enrollment in the batch. */
const onRoster = (db: DbLike, batchId: string) =>
  and(
    eq(students.status, 'active'),
    inArray(
      students.id,
      db
        .select({ id: enrollments.studentId })
        .from(enrollments)
        .where(and(eq(enrollments.batchId, batchId), eq(enrollments.status, 'active'))),
    ),
  );

const loadRoster = (db: DbLike, batchId: string): Person[] =>
  db
    .select(personColumns)
    .from(students)
    .where(onRoster(db, batchId))
    .orderBy(...byName)
    .all();

/**
 * Results cover the roster plus anyone who has marks, so a later withdrawal or year-end
 * promotion neither erases a student's result nor shifts everyone else's published rank.
 */
const loadParticipants = (db: DbLike, exam: ExamListItem): Person[] =>
  db
    .select(personColumns)
    .from(students)
    .where(
      or(
        onRoster(db, exam.batchId),
        inArray(
          students.id,
          db
            .select({ id: examMarks.studentId })
            .from(examMarks)
            .innerJoin(examSubjects, eq(examSubjects.id, examMarks.examSubjectId))
            .where(eq(examSubjects.examId, exam.id)),
        ),
      ),
    )
    .orderBy(...byName)
    .all();

const loadSubjects = (db: DbLike, examId: string): ExamSubject[] =>
  db
    .select({ id: examSubjects.id, name: examSubjects.name, maxMarks: examSubjects.maxMarks })
    .from(examSubjects)
    .where(eq(examSubjects.examId, examId))
    .orderBy(asc(examSubjects.sortOrder))
    .all();

const cellKey = (studentId: string, subjectId: string) => `${studentId}:${subjectId}`;

/** Entered cells only: a row that is neither a mark nor an absence means "not entered". */
function loadMarks(db: DbLike, examId: string): Map<string, Cell> {
  const rows = db
    .select({
      subjectId: examMarks.examSubjectId,
      studentId: examMarks.studentId,
      marks: examMarks.marks,
      absent: examMarks.absent,
    })
    .from(examMarks)
    .innerJoin(examSubjects, eq(examSubjects.id, examMarks.examSubjectId))
    .where(eq(examSubjects.examId, examId))
    .all();
  const cells = new Map<string, Cell>();
  for (const r of rows) {
    if (r.marks !== null || r.absent) {
      cells.set(cellKey(r.studentId, r.subjectId), {
        marks: r.absent ? null : r.marks,
        absent: r.absent,
      });
    }
  }
  return cells;
}

// ---------------------------------------------------------------- exam list items
type ExamRow = { exam: typeof exams.$inferSelect; batchName: string };

const selectExams = (db: DbLike) =>
  db
    .select({ exam: exams, batchName: batches.name })
    .from(exams)
    .innerJoin(batches, eq(batches.id, exams.batchId));

/** Newest held first; exams held the same day keep creation order (rowid), newest first. */
const newestFirst = [desc(exams.heldOn), sql`exams.rowid desc`];

/** One grouped query per figure, however many exams are listed. */
function toListItems(db: DbLike, rows: ExamRow[]): ExamListItem[] {
  if (rows.length === 0) return [];
  const examIds = rows.map((r) => r.exam.id);
  const batchIds = [...new Set(rows.map((r) => r.exam.batchId))];

  const subjectStats = new Map(
    db
      .select({
        examId: examSubjects.examId,
        subjectCount: count(),
        maxTotal: sql<number>`sum(${examSubjects.maxMarks})`,
      })
      .from(examSubjects)
      .where(inArray(examSubjects.examId, examIds))
      .groupBy(examSubjects.examId)
      .all()
      .map((r) => [r.examId, r] as const),
  );
  const rosterSizes = new Map(
    db
      .select({ batchId: enrollments.batchId, n: count() })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(
        and(
          inArray(enrollments.batchId, batchIds),
          eq(enrollments.status, 'active'),
          eq(students.status, 'active'),
        ),
      )
      .groupBy(enrollments.batchId)
      .all()
      .map((r) => [r.batchId, r.n] as const),
  );
  // Subjects entered (a mark or "absent") per student, so one query gives both "has any mark" and
  // "every subject done". Subject teachers fill their own subject at different times, so they differ.
  const markedCounts = new Map<string, number>();
  const completeCounts = new Map<string, number>();
  const perStudent = db
    .select({ examId: exams.id, entered: count() })
    .from(examMarks)
    .innerJoin(examSubjects, eq(examSubjects.id, examMarks.examSubjectId))
    .innerJoin(exams, eq(exams.id, examSubjects.examId))
    .innerJoin(
      enrollments,
      and(
        eq(enrollments.studentId, examMarks.studentId),
        eq(enrollments.batchId, exams.batchId),
        eq(enrollments.status, 'active'),
      ),
    )
    .innerJoin(students, and(eq(students.id, examMarks.studentId), eq(students.status, 'active')))
    .where(
      and(inArray(exams.id, examIds), or(isNotNull(examMarks.marks), eq(examMarks.absent, true))),
    )
    .groupBy(exams.id, examMarks.studentId)
    .all();
  for (const r of perStudent) {
    markedCounts.set(r.examId, (markedCounts.get(r.examId) ?? 0) + 1);
    if (r.entered >= (subjectStats.get(r.examId)?.subjectCount ?? Number.POSITIVE_INFINITY)) {
      completeCounts.set(r.examId, (completeCounts.get(r.examId) ?? 0) + 1);
    }
  }

  return rows.map(({ exam, batchName }) => ({
    id: exam.id,
    title: exam.title,
    heldOn: exam.heldOn,
    batchId: exam.batchId,
    batchName,
    status: exam.status,
    subjectCount: subjectStats.get(exam.id)?.subjectCount ?? 0,
    maxTotal: subjectStats.get(exam.id)?.maxTotal ?? 0,
    markedCount: markedCounts.get(exam.id) ?? 0,
    completeCount: completeCounts.get(exam.id) ?? 0,
    studentCount: rosterSizes.get(exam.batchId) ?? 0,
  }));
}

export function listExams(
  db: DbLike,
  filter: { batchId?: string; status?: 'draft' | 'published' },
): ExamListItem[] {
  const rows = selectExams(db)
    .where(
      and(
        filter.batchId ? eq(exams.batchId, filter.batchId) : undefined,
        filter.status ? eq(exams.status, filter.status) : undefined,
      ),
    )
    .orderBy(...newestFirst)
    .all();
  return toListItems(db, rows);
}

function requireExam(db: DbLike, id: string): ExamListItem {
  const row = selectExams(db).where(eq(exams.id, id)).get();
  if (!row) throw notFound('Exam not found');
  return toListItems(db, [row])[0]!;
}

export function getExamDetail(db: DbLike, examId: string): ExamDetail {
  const exam = requireExam(db, examId);
  const subjects = loadSubjects(db, examId);
  const cells = loadMarks(db, examId);
  return {
    exam,
    subjects,
    students: loadRoster(db, exam.batchId).map((p) => ({
      ...p,
      marks: Object.fromEntries(
        subjects.flatMap((s) => {
          const cell = cells.get(cellKey(p.studentId, s.id));
          return cell ? [[s.id, cell]] : [];
        }),
      ),
    })),
  };
}

// ---------------------------------------------------------------- exam lifecycle
export function createExam(db: Db, actor: AuditActor, input: ExamInput): ExamDetail {
  const names = new Set<string>();
  for (const [i, subject] of input.subjects.entries()) {
    const key = subject.name.toLowerCase();
    if (names.has(key)) {
      throw validationError(`subjects.${i}.name`, `"${subject.name}" is listed twice`);
    }
    names.add(key);
  }

  const id = db.transaction((tx) => {
    const batch = tx
      .select({ name: batches.name })
      .from(batches)
      .where(eq(batches.id, input.batchId))
      .get();
    if (!batch) throw notFound('Batch not found');
    const examId = newId();
    tx.insert(exams)
      .values({
        id: examId,
        batchId: input.batchId,
        title: input.title,
        heldOn: input.heldOn,
        createdBy: actor.id,
      })
      .run();
    tx.insert(examSubjects)
      .values(
        input.subjects.map((s, sortOrder) => ({
          id: newId(),
          examId,
          name: s.name,
          maxMarks: s.maxMarks,
          sortOrder,
        })),
      )
      .run();
    audit(tx, actor, {
      action: 'exam.created',
      entity: 'exam',
      entityId: examId,
      summary: `Created exam "${input.title}" for ${batch.name} (${input.subjects.length} subjects)`,
      details: {
        batchId: input.batchId,
        title: input.title,
        heldOn: input.heldOn,
        subjects: input.subjects,
      },
    });
    return examId;
  });
  return getExamDetail(db, id);
}

export function updateExam(
  db: Db,
  examId: string,
  patch: { title?: string; heldOn?: string },
): ExamDetail {
  requireExam(db, examId);
  if (patch.title !== undefined || patch.heldOn !== undefined) {
    db.update(exams)
      .set({ title: patch.title, heldOn: patch.heldOn })
      .where(eq(exams.id, examId))
      .run();
  }
  return getExamDetail(db, examId);
}

export function deleteExam(db: Db, actor: AuditActor, examId: string): void {
  db.transaction((tx) => {
    const exam = requireExam(tx, examId);
    if (exam.status !== 'draft') {
      throw conflict('Published exams cannot be deleted', 'EXAM_PUBLISHED');
    }
    // Subjects and their marks go with it (ON DELETE CASCADE).
    tx.delete(exams).where(eq(exams.id, examId)).run();
    audit(tx, actor, {
      action: 'exam.deleted',
      entity: 'exam',
      entityId: examId,
      summary: `Deleted draft exam "${exam.title}" of ${exam.batchName}`,
      details: {
        title: exam.title,
        batchId: exam.batchId,
        subjectCount: exam.subjectCount,
        markedCount: exam.markedCount,
      },
    });
  });
}

export function publishExam(
  db: Db,
  actor: AuditActor,
  examId: string,
  now: Date,
): { detail: ExamDetail; studentIds: string[] } {
  const studentIds = db.transaction((tx) => {
    const exam = requireExam(tx, examId);
    if (exam.status === 'published') {
      throw conflict('This exam is already published', 'ALREADY_PUBLISHED');
    }
    if (exam.markedCount === 0) throw conflict('Enter marks before publishing', 'NO_MARKS');
    tx.update(exams)
      .set({ status: 'published', publishedAt: now.toISOString() })
      .where(eq(exams.id, examId))
      .run();
    audit(tx, actor, {
      action: 'exam.published',
      entity: 'exam',
      entityId: examId,
      summary: `Published results of "${exam.title}" for ${exam.batchName}`,
      details: {
        title: exam.title,
        batchId: exam.batchId,
        markedCount: exam.markedCount,
        studentCount: exam.studentCount,
      },
    });
    return loadRoster(tx, exam.batchId).map((p) => p.studentId);
  });
  return { detail: getExamDetail(db, examId), studentIds };
}

// ---------------------------------------------------------------- marks
interface Change {
  student: Person;
  subject: ExamSubject;
  from: Cell | null;
  to: Cell | null;
}

const sameCell = (a: Cell | null, b: Cell | null) =>
  (a?.marks ?? null) === (b?.marks ?? null) && (a?.absent ?? false) === (b?.absent ?? false);

/**
 * Validates every entry, then applies only the cells that differ, all in one transaction: a bad
 * entry rejects the whole save. `updatedStudents` is who to notify (non-empty only for a
 * published exam).
 */
export function saveMarks(
  db: Db,
  actor: AuditActor,
  examId: string,
  entries: MarkEntry[],
  now: Date,
): { detail: ExamDetail; updatedStudents: Person[] } {
  const updatedStudents = db.transaction((tx) => {
    const exam = requireExam(tx, examId);
    const subjects = new Map(loadSubjects(tx, examId).map((s) => [s.id, s] as const));
    const roster = new Map(loadRoster(tx, exam.batchId).map((p) => [p.studentId, p] as const));
    const before = loadMarks(tx, examId);

    const seen = new Set<string>();
    const changes: Change[] = [];
    for (const [i, entry] of entries.entries()) {
      const subject = subjects.get(entry.examSubjectId);
      if (!subject) {
        throw validationError(
          `entries.${i}.examSubjectId`,
          'That subject is not part of this exam',
        );
      }
      const student = roster.get(entry.studentId);
      if (!student) {
        throw validationError(
          `entries.${i}.studentId`,
          "That student is not on this exam's roster",
        );
      }
      const key = cellKey(student.studentId, subject.id);
      const label = `${student.name} / ${subject.name}`;
      if (seen.has(key)) throw validationError(`entries.${i}.marks`, `${label} is listed twice`);
      seen.add(key);

      // Absent wins over any marks sent with it; marks null means "clear this cell".
      const to: Cell | null = entry.absent
        ? { marks: null, absent: true }
        : entry.marks === null
          ? null
          : { marks: entry.marks, absent: false };
      if (to?.marks != null) {
        if (to.marks < 0 || to.marks > subject.maxMarks) {
          throw validationError(
            `entries.${i}.marks`,
            `${label}: marks must be between 0 and ${subject.maxMarks}`,
          );
        }
        if (!hasValidPrecision(to.marks)) {
          throw validationError(`entries.${i}.marks`, `${label}: use at most 2 decimal places`);
        }
      }
      const from = before.get(key) ?? null;
      if (!sameCell(from, to)) changes.push({ student, subject, from, to });
    }

    const stamp = { updatedBy: actor.id, updatedAt: now.toISOString() };
    for (const { student, subject, to } of changes) {
      if (to === null) {
        tx.delete(examMarks)
          .where(
            and(
              eq(examMarks.examSubjectId, subject.id),
              eq(examMarks.studentId, student.studentId),
            ),
          )
          .run();
      } else {
        tx.insert(examMarks)
          .values({ examSubjectId: subject.id, studentId: student.studentId, ...to, ...stamp })
          .onConflictDoUpdate({
            target: [examMarks.examSubjectId, examMarks.studentId],
            set: { ...to, ...stamp },
          })
          .run();
      }
    }

    const byStudent = new Map<string, Change[]>();
    for (const change of changes) {
      byStudent.set(change.student.studentId, [
        ...(byStudent.get(change.student.studentId) ?? []),
        change,
      ]);
    }
    if (exam.status === 'draft') {
      if (changes.length > 0) {
        audit(tx, actor, {
          action: 'marks.entered',
          entity: 'exam',
          entityId: examId,
          summary: `Entered marks for "${exam.title}": ${changes.length} entries for ${byStudent.size} students`,
          details: { entries: changes.length, students: byStudent.size },
        });
      }
      return [];
    }
    for (const [studentId, list] of byStudent) {
      const student = list[0]!.student;
      audit(tx, actor, {
        action: 'marks.updated',
        entity: 'exam',
        entityId: examId,
        summary: `Updated marks of ${student.name} (${student.admissionNo}) in "${exam.title}"`,
        details: {
          studentId,
          changes: list.map((c) => ({ subject: c.subject.name, from: c.from, to: c.to })),
        },
      });
    }
    return [...byStudent.values()].map((list) => list[0]!.student);
  });
  return { detail: getExamDetail(db, examId), updatedStudents };
}

// ---------------------------------------------------------------- results
function buildResults(db: DbLike, exam: ExamListItem): ExamResults {
  const subjects = loadSubjects(db, exam.id);
  const cells = loadMarks(db, exam.id);
  const scored = loadParticipants(db, exam).map((p) => {
    const perSubject = subjects.map((s) => {
      const cell = cells.get(cellKey(p.studentId, s.id));
      return {
        examSubjectId: s.id,
        marks: cell?.marks ?? null,
        absent: cell?.absent ?? false,
        maxMarks: s.maxMarks,
      };
    });
    // Absent counts as zero but does not make a student "entered".
    const real = perSubject.flatMap((s) => (s.marks === null ? [] : [s.marks]));
    return { ...p, perSubject, total: sumMarks(real), entered: real.length > 0 };
  });

  const rows = rankResults(scored).map((r) => ({
    rank: r.rank,
    studentId: r.studentId,
    admissionNo: r.admissionNo,
    name: r.name,
    total: r.total,
    percent: r.entered ? percentOf(r.total, exam.maxTotal) : null,
    perSubject: r.perSubject,
  }));
  const ranked = rows.filter((r) => r.rank !== null);
  return {
    exam,
    subjects,
    rows,
    stats: {
      count: ranked.length,
      ...classStats(ranked.map((r) => r.total)),
      maxTotal: exam.maxTotal,
    },
  };
}

export function getExamResults(db: DbLike, examId: string): ExamResults {
  return buildResults(db, requireExam(db, examId));
}

/** Published exams the student sat (or is rostered for), newest first. Never exposes classmates. */
export function getStudentResults(db: DbLike, studentId: string): StudentResult[] {
  const rows = selectExams(db)
    .where(
      and(
        eq(exams.status, 'published'),
        or(
          inArray(
            exams.batchId,
            db
              .select({ id: enrollments.batchId })
              .from(enrollments)
              .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active'))),
          ),
          inArray(
            exams.id,
            db
              .select({ id: examSubjects.examId })
              .from(examMarks)
              .innerJoin(examSubjects, eq(examSubjects.id, examMarks.examSubjectId))
              .where(eq(examMarks.studentId, studentId)),
          ),
        ),
      ),
    )
    .orderBy(...newestFirst)
    .all();

  return toListItems(db, rows).flatMap((exam) => {
    const { subjects, rows: resultRows, stats } = buildResults(db, exam);
    const mine = resultRows.find((r) => r.studentId === studentId);
    if (!mine) return [];
    const result: StudentResult = {
      exam: { id: exam.id, title: exam.title, heldOn: exam.heldOn, batchName: exam.batchName },
      subjects: mine.perSubject.map((p, i) => ({
        examSubjectId: p.examSubjectId,
        name: subjects[i]!.name,
        maxMarks: p.maxMarks,
        marks: p.marks,
        absent: p.absent,
      })),
      total: mine.total,
      maxTotal: exam.maxTotal,
      percent: mine.percent,
      rank: mine.rank,
      rankedOf: stats.count,
      classAverage: stats.average,
      highestTotal: stats.highest,
    };
    return [result];
  });
}
