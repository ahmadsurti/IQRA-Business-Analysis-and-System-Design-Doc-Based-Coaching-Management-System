import {
  type Credentials,
  type StudentCreated,
  type StudentDetail,
  type StudentListItem,
  type studentCreateSchema,
  type studentUpdateSchema,
  todayIST,
} from '@iqra/shared';
import { and, asc, count, eq, inArray, or, type SQLWrapper, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, DbLike } from '../../db/client';
import {
  academicYears,
  batches,
  enrollments,
  studentAccess,
  students,
  users,
} from '../../db/schema';
import { type AuditActor, audit } from '../../lib/audit';
import { conflict, HttpError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { formatAdmissionNo, nextSequence } from '../../lib/sequences';
import { setFeePlan } from '../fees/plan';
import { outstandingByStudent } from '../fees/service';
import { getInstitute } from '../institute/service';
import { insertUser, prepareCredentials, resetPassword } from '../users/service';
import { pickContact } from './contact';
import { getStudentSummaries } from './summary';

export type NewStudent = z.output<typeof studentCreateSchema>;
export type StudentPatch = z.output<typeof studentUpdateSchema>;
/** Result of `prepareCredentials()`: hash it BEFORE the transaction, pass it in. */
export type PreparedCredentials = Awaited<ReturnType<typeof prepareCredentials>>;
export type Actor = AuditActor & { id: string };

const requireStudent = (db: DbLike, id: string) => {
  const student = db
    .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
    .from(students)
    .where(eq(students.id, id))
    .get();
  if (!student) throw notFound('Student not found');
  return student;
};

/** A batch students can be added to: it must exist and still be active. */
function requireOpenBatch(db: DbLike, batchId: string) {
  const batch = db.select().from(batches).where(eq(batches.id, batchId)).get();
  if (!batch) throw notFound('Batch not found', 'BATCH_NOT_FOUND');
  if (!batch.active) {
    const message = `${batch.name} is not taking new students`;
    throw new HttpError(409, 'BATCH_INACTIVE', message, { batchId: message });
  }
  return batch;
}

// ---------------------------------------------------------------- create
/**
 * The one place a student is admitted, for both the single form and bulk import, so the two
 * cannot diverge. Synchronous: call it inside `db.transaction` with credentials already hashed.
 * The family login id is the admission number (shown as issued; sign-in ignores case).
 */
export function createStudentInTx(
  tx: DbLike,
  input: NewStudent,
  credentials: PreparedCredentials,
  actor: Actor,
  now: Date,
): { id: string; admissionNo: string; credentials: Credentials } {
  const { batchId, monthlyFee, joinedOn, ...profile } = input;
  const batch = requireOpenBatch(tx, batchId);
  const joined = joinedOn ?? todayIST(now);
  const admissionNo = formatAdmissionNo(
    getInstitute(tx).admissionPrefix,
    nextSequence(tx, 'admission'),
  );

  const id = newId();
  const stamp = now.toISOString();
  tx.insert(students)
    .values({
      id,
      admissionNo,
      ...profile,
      joinedOn: joined,
      createdAt: stamp,
      updatedAt: stamp,
    })
    .run();
  const family = insertUser(tx, {
    role: 'family',
    loginId: admissionNo,
    name: profile.name,
    passwordHash: credentials.passwordHash,
  });
  tx.insert(studentAccess).values({ userId: family.id, studentId: id }).run();
  tx.insert(enrollments).values({ id: newId(), studentId: id, batchId, joinedOn: joined }).run();
  setFeePlan(tx, {
    studentId: id,
    academicYearId: batch.academicYearId,
    monthlyFee: monthlyFee ?? batch.monthlyFee,
    effectiveFrom: joined.slice(0, 7),
    actorId: actor.id,
  });
  audit(tx, actor, {
    action: 'student.created',
    entity: 'student',
    entityId: id,
    summary: `Admitted ${profile.name} (${admissionNo}) to ${batch.name}`,
    details: { batchId, joinedOn: joined, monthlyFee: monthlyFee ?? batch.monthlyFee },
  });
  return {
    id,
    admissionNo,
    credentials: { loginId: admissionNo, tempPassword: credentials.tempPassword },
  };
}

export async function createStudent(
  db: Db,
  actor: Actor,
  input: NewStudent,
  now: Date,
): Promise<StudentCreated> {
  const prepared = await prepareCredentials();
  return db.transaction((tx) => {
    const created = createStudentInTx(tx, input, prepared, actor, now);
    return { student: getStudentDetail(tx, created.id, true), credentials: created.credentials };
  });
}

// ---------------------------------------------------------------- read
/** `withLoginId` is for owner/staff: families already know their own login. */
export function getStudentDetail(db: DbLike, id: string, withLoginId: boolean): StudentDetail {
  const [summary] = getStudentSummaries(db, [id]);
  const row = db.select().from(students).where(eq(students.id, id)).get();
  if (!summary || !row) throw notFound('Student not found');
  const enrolled = db
    .select({
      id: enrollments.id,
      batchId: batches.id,
      batchName: batches.name,
      academicYearLabel: academicYears.label,
      status: enrollments.status,
      joinedOn: enrollments.joinedOn,
    })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .innerJoin(academicYears, eq(academicYears.id, batches.academicYearId))
    .where(eq(enrollments.studentId, id))
    .orderBy(asc(enrollments.joinedOn), asc(batches.name))
    .all();
  return {
    ...summary,
    gender: row.gender,
    dob: row.dob,
    school: row.school,
    address: row.address,
    fatherName: row.fatherName,
    fatherPhone: row.fatherPhone,
    motherName: row.motherName,
    motherPhone: row.motherPhone,
    altPhone: row.altPhone,
    primaryContact: row.primaryContact,
    joinedOn: row.joinedOn,
    notes: row.notes,
    enrollments: enrolled,
    ...(withLoginId && { loginId: row.admissionNo }),
  };
}

export interface StudentFilter {
  q?: string;
  batchId?: string;
  status?: 'active' | 'inactive';
  limit: number;
  offset: number;
}

// instr() rather than LIKE: no wildcard escaping, so a search for "%" finds a literal "%".
const contains = (column: SQLWrapper, needle: string) =>
  sql`instr(lower(${column}), lower(${needle})) > 0`;

/**
 * Ordered by name. `outstanding` is attached only when the caller may see fees (owner);
 * for staff the key is absent altogether.
 */
export function listStudents(
  db: DbLike,
  filter: StudentFilter,
  opts: { withOutstanding: boolean; now: Date },
): { items: StudentListItem[]; total: number } {
  const { q } = filter;
  // People paste "98765 43210" from WhatsApp; phones are stored as bare digits.
  const phoneNeedle = q?.replace(/[\s-]/g, '') || q;
  const where = and(
    filter.status ? eq(students.status, filter.status) : undefined,
    filter.batchId
      ? sql`EXISTS (SELECT 1 FROM ${enrollments} WHERE ${enrollments.studentId} = ${students.id}
          AND ${enrollments.batchId} = ${filter.batchId} AND ${enrollments.status} = 'active')`
      : undefined,
    q && phoneNeedle
      ? or(
          contains(students.name, q),
          contains(students.admissionNo, q),
          contains(students.fatherPhone, phoneNeedle),
          contains(students.motherPhone, phoneNeedle),
          contains(students.altPhone, phoneNeedle),
        )
      : undefined,
  );

  const total = db.select({ n: count() }).from(students).where(where).get()!.n;
  const rows = db
    .select()
    .from(students)
    .where(where)
    .orderBy(sql`${students.name} COLLATE NOCASE`, students.id)
    .limit(filter.limit)
    .offset(filter.offset)
    .all();
  const summaries = new Map(
    getStudentSummaries(
      db,
      rows.map((r) => r.id),
    ).map((s) => [s.id, s]),
  );
  const owed = opts.withOutstanding ? outstandingByStudent(db, todayIST(opts.now)) : null;

  const items = rows.map(
    (r): StudentListItem => ({
      ...summaries.get(r.id)!,
      fatherName: r.fatherName,
      fatherPhone: r.fatherPhone,
      motherName: r.motherName,
      motherPhone: r.motherPhone,
      contactPhone: pickContact(r).phone,
      ...(owed && { outstanding: owed.get(r.id) ?? 0 }),
    }),
  );
  return { items, total };
}

// ---------------------------------------------------------------- update
/**
 * Setting a student inactive changes nothing else: enrollments and the family login stay as
 * they are, so parents can still read the fee statement. Attendance and exam rosters are
 * expected to skip inactive students themselves.
 */
export function updateStudent(
  db: Db,
  actor: Actor,
  id: string,
  patch: StudentPatch,
  now: Date,
): StudentDetail {
  return db.transaction((tx) => {
    const current = tx.select().from(students).where(eq(students.id, id)).get();
    if (!current) throw notFound('Student not found');
    const changed = (Object.keys(patch) as (keyof StudentPatch)[]).filter(
      (field) => patch[field] !== undefined && patch[field] !== current[field],
    );
    if (changed.length === 0) return getStudentDetail(tx, id, true);

    const next = { ...current, ...patch };
    if (!(next.fatherPhone || next.motherPhone || next.altPhone)) {
      const message = 'Keep at least one parent phone number';
      throw new HttpError(422, 'VALIDATION', message, { fatherPhone: message });
    }

    const stamp = now.toISOString();
    tx.update(students)
      .set({ ...patch, updatedAt: stamp })
      .where(eq(students.id, id))
      .run();
    if (changed.includes('name')) {
      // The family login carries the student's name, so a corrected spelling must reach it too.
      tx.update(users)
        .set({ name: next.name, updatedAt: stamp })
        .where(
          inArray(
            users.id,
            tx
              .select({ id: studentAccess.userId })
              .from(studentAccess)
              .where(eq(studentAccess.studentId, id)),
          ),
        )
        .run();
    }
    // Field names only: the audit log is not a second copy of a minor's personal data.
    const parts = changed.map((f) =>
      f === 'status' ? `status ${current.status} to ${next.status}` : f,
    );
    audit(tx, actor, {
      action: 'student.updated',
      entity: 'student',
      entityId: id,
      summary: `Updated ${current.name} (${current.admissionNo}): ${parts.join(', ')}`,
      details: { fields: changed },
    });
    return getStudentDetail(tx, id, true);
  });
}

// ---------------------------------------------------------------- enrollments
/** Adds the student to a batch, or re-activates a withdrawn/completed enrollment. Fee plans are untouched. */
export function enrollStudent(
  db: Db,
  actor: Actor,
  studentId: string,
  batchId: string,
  now: Date,
): StudentDetail {
  return db.transaction((tx) => {
    const student = requireStudent(tx, studentId);
    const batch = requireOpenBatch(tx, batchId);
    const existing = tx
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.studentId, studentId), eq(enrollments.batchId, batchId)))
      .get();
    if (existing?.status === 'active') {
      throw conflict(`${student.name} is already in ${batch.name}`, 'ALREADY_ENROLLED');
    }
    if (existing) {
      tx.update(enrollments)
        .set({ status: 'active', leftOn: null })
        .where(eq(enrollments.id, existing.id))
        .run();
    } else {
      tx.insert(enrollments)
        .values({ id: newId(), studentId, batchId, joinedOn: todayIST(now) })
        .run();
    }
    audit(tx, actor, {
      action: existing ? 'student.reenrolled' : 'student.enrolled',
      entity: 'student',
      entityId: studentId,
      summary: `${existing ? 'Re-enrolled' : 'Enrolled'} ${student.name} (${student.admissionNo}) in ${batch.name}`,
      details: { batchId },
    });
    return getStudentDetail(tx, studentId, true);
  });
}

export function withdrawStudent(
  db: Db,
  actor: Actor,
  studentId: string,
  batchId: string,
  now: Date,
): StudentDetail {
  return db.transaction((tx) => {
    const student = requireStudent(tx, studentId);
    const active = tx
      .select({ id: enrollments.id, batchName: batches.name })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(
        and(
          eq(enrollments.studentId, studentId),
          eq(enrollments.batchId, batchId),
          eq(enrollments.status, 'active'),
        ),
      )
      .get();
    if (!active) throw notFound('This student is not in that batch', 'ENROLLMENT_NOT_FOUND');
    tx.update(enrollments)
      .set({ status: 'withdrawn', leftOn: todayIST(now) })
      .where(eq(enrollments.id, active.id))
      .run();
    audit(tx, actor, {
      action: 'student.withdrawn',
      entity: 'student',
      entityId: studentId,
      summary: `Withdrew ${student.name} (${student.admissionNo}) from ${active.batchName}`,
      details: { batchId },
    });
    return getStudentDetail(tx, studentId, true);
  });
}

// ---------------------------------------------------------------- family login
export async function resetFamilyPassword(
  db: Db,
  actor: Actor,
  studentId: string,
  now: Date,
): Promise<Credentials> {
  const student = requireStudent(db, studentId);
  const link = db
    .select({ userId: studentAccess.userId })
    .from(studentAccess)
    .where(eq(studentAccess.studentId, studentId))
    .get();
  if (!link) throw notFound('This student has no family login', 'NO_FAMILY_LOGIN');
  const { tempPassword } = await resetPassword(db, actor, link.userId, now);
  return { loginId: student.admissionNo, tempPassword };
}
