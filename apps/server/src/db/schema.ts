import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * Conventions
 * - Primary keys are app-generated sortable ids (see lib/ids.ts).
 * - Instants are ISO-8601 UTC strings; business dates are 'YYYY-MM-DD' (IST); periods are 'YYYY-MM'.
 * - Money is integer paise.
 * - Immutability of payments / fee_charges / audit_log is enforced by triggers in the
 *   hand-written migration (0001_invariants.sql), not here.
 */
const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
const createdAt = () => text('created_at').notNull().default(now);
const updatedAt = () => text('updated_at').notNull().default(now);
const flag = (name: string, def: boolean) =>
  integer(name, { mode: 'boolean' }).notNull().default(def);

export const institute = sqliteTable(
  'institute',
  {
    id: integer('id').primaryKey(),
    name: text('name').notNull(),
    tagline: text('tagline'),
    phone: text('phone'),
    address: text('address'),
    receiptPrefix: text('receipt_prefix').notNull().default('IQRA'),
    admissionPrefix: text('admission_prefix').notNull().default('IQ'),
    feeDueDay: integer('fee_due_day').notNull().default(5),
    upiId: text('upi_id'),
    updatedAt: updatedAt(),
  },
  (t) => [check('institute_singleton', sql`${t.id} = 1`)],
);

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    role: text('role', { enum: ['owner', 'staff', 'family'] }).notNull(),
    /** Lower-cased. Staff: 10-digit phone. Family: the student's admission number. */
    loginId: text('login_id').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    mustChangePassword: flag('must_change_password', true),
    active: flag('active', true),
    failedLogins: integer('failed_logins').notNull().default(0),
    lockedUntil: text('locked_until'),
    lastLoginAt: text('last_login_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_login_id_uq').on(t.loginId)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    /** SHA-256 of the cookie token. The raw token is never stored. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    lastSeenAt: text('last_seen_at').notNull().default(now),
    expiresAt: text('expires_at').notNull(),
    userAgent: text('user_agent'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

export const academicYears = sqliteTable(
  'academic_years',
  {
    id: text('id').primaryKey(),
    label: text('label').notNull(),
    startsOn: text('starts_on').notNull(),
    endsOn: text('ends_on').notNull(),
    isCurrent: flag('is_current', false),
  },
  (t) => [uniqueIndex('academic_years_label_uq').on(t.label)],
);

export const batches = sqliteTable(
  'batches',
  {
    id: text('id').primaryKey(),
    academicYearId: text('academic_year_id')
      .notNull()
      .references(() => academicYears.id),
    name: text('name').notNull(),
    /** Default monthly fee (paise) copied into a new student's fee plan. */
    monthlyFee: integer('monthly_fee').notNull().default(0),
    active: flag('active', true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('batches_year_name_uq').on(t.academicYearId, t.name)],
);

export const students = sqliteTable(
  'students',
  {
    id: text('id').primaryKey(),
    /** Permanent, never reused, never encodes class/year. e.g. IQ0042. Also the family login id. */
    admissionNo: text('admission_no').notNull(),
    name: text('name').notNull(),
    gender: text('gender', { enum: ['male', 'female', 'other'] }),
    dob: text('dob'),
    school: text('school'),
    address: text('address'),
    fatherName: text('father_name'),
    fatherPhone: text('father_phone'),
    motherName: text('mother_name'),
    motherPhone: text('mother_phone'),
    altPhone: text('alt_phone'),
    primaryContact: text('primary_contact', { enum: ['father', 'mother'] })
      .notNull()
      .default('father'),
    status: text('status', { enum: ['active', 'inactive'] })
      .notNull()
      .default('active'),
    joinedOn: text('joined_on').notNull(),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('students_admission_no_uq').on(t.admissionNo),
    index('students_name_idx').on(t.name),
  ],
);

/** Links a login to the students it may see. Today: one family login per student. */
export const studentAccess = sqliteTable(
  'student_access',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.studentId] }),
    index('student_access_student_idx').on(t.studentId),
  ],
);

export const enrollments = sqliteTable(
  'enrollments',
  {
    id: text('id').primaryKey(),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id),
    batchId: text('batch_id')
      .notNull()
      .references(() => batches.id),
    status: text('status', { enum: ['active', 'completed', 'withdrawn'] })
      .notNull()
      .default('active'),
    joinedOn: text('joined_on').notNull(),
    leftOn: text('left_on'),
  },
  (t) => [
    uniqueIndex('enrollments_student_batch_uq').on(t.studentId, t.batchId),
    index('enrollments_batch_idx').on(t.batchId),
  ],
);

// ---------------------------------------------------------------- fees
export const feePlans = sqliteTable(
  'fee_plans',
  {
    id: text('id').primaryKey(),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id),
    academicYearId: text('academic_year_id')
      .notNull()
      .references(() => academicYears.id),
    monthlyFee: integer('monthly_fee').notNull(),
    firstPeriod: text('first_period').notNull(),
    lastPeriod: text('last_period').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('fee_plans_student_year_uq').on(t.studentId, t.academicYearId)],
);

/** Append-only (triggers). Mistakes are voided with a reason, never edited or deleted. */
export const feeCharges = sqliteTable(
  'fee_charges',
  {
    id: text('id').primaryKey(),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id),
    academicYearId: text('academic_year_id')
      .notNull()
      .references(() => academicYears.id),
    /** 'YYYY-MM' for monthly tuition; null for one-off charges. */
    period: text('period'),
    label: text('label').notNull(),
    amount: integer('amount').notNull(),
    dueOn: text('due_on').notNull(),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
    voidedAt: text('voided_at'),
    voidedBy: text('voided_by').references(() => users.id),
    voidReason: text('void_reason'),
  },
  (t) => [
    check('fee_charges_amount_pos', sql`${t.amount} > 0`),
    index('fee_charges_student_due_idx').on(t.studentId, t.dueOn),
  ],
);

/** Append-only (triggers). */
export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(),
    receiptNo: text('receipt_no').notNull(),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id),
    amount: integer('amount').notNull(),
    paidOn: text('paid_on').notNull(),
    mode: text('mode', { enum: ['cash', 'upi', 'bank', 'cheque', 'other'] }).notNull(),
    reference: text('reference'),
    note: text('note'),
    /** JSON snapshot: [{ label, amount }] — which charges this payment covered when issued. */
    allocation: text('allocation').notNull().default('[]'),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
    voidedAt: text('voided_at'),
    voidedBy: text('voided_by').references(() => users.id),
    voidReason: text('void_reason'),
  },
  (t) => [
    check('payments_amount_pos', sql`${t.amount} > 0`),
    uniqueIndex('payments_receipt_no_uq').on(t.receiptNo),
    index('payments_student_idx').on(t.studentId),
    index('payments_paid_on_idx').on(t.paidOn),
  ],
);

// ---------------------------------------------------------------- attendance
export const attendanceSessions = sqliteTable(
  'attendance_sessions',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => batches.id),
    date: text('date').notNull(),
    slot: integer('slot').notNull().default(1),
    title: text('title'),
    takenBy: text('taken_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('attendance_sessions_uq').on(t.batchId, t.date, t.slot),
    index('attendance_sessions_date_idx').on(t.date),
  ],
);

export const attendanceMarks = sqliteTable(
  'attendance_marks',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id),
    /** P present · A absent · L late · E excused */
    status: text('status', { enum: ['P', 'A', 'L', 'E'] }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.studentId] }),
    index('attendance_marks_student_idx').on(t.studentId),
  ],
);

// ---------------------------------------------------------------- exams
export const exams = sqliteTable(
  'exams',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => batches.id),
    title: text('title').notNull(),
    heldOn: text('held_on').notNull(),
    status: text('status', { enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    publishedAt: text('published_at'),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('exams_batch_idx').on(t.batchId)],
);

export const examSubjects = sqliteTable(
  'exam_subjects',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id')
      .notNull()
      .references(() => exams.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    maxMarks: integer('max_marks').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('exam_subjects_exam_idx').on(t.examId)],
);

export const examMarks = sqliteTable(
  'exam_marks',
  {
    examSubjectId: text('exam_subject_id')
      .notNull()
      .references(() => examSubjects.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => students.id),
    /** null + absent=false means "not entered yet". */
    marks: real('marks'),
    absent: flag('absent', false),
    updatedBy: text('updated_by').references(() => users.id),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.examSubjectId, t.studentId] }),
    index('exam_marks_student_idx').on(t.studentId),
  ],
);

// ---------------------------------------------------------------- comms
export const notices = sqliteTable(
  'notices',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    audience: text('audience', { enum: ['all', 'batch'] }).notNull(),
    batchId: text('batch_id').references(() => batches.id),
    pinned: flag('pinned', false),
    expiresOn: text('expires_on'),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
    deletedAt: text('deleted_at'),
  },
  (t) => [index('notices_created_idx').on(t.createdAt)],
);

export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: createdAt(),
    lastOkAt: text('last_ok_at'),
  },
  (t) => [uniqueIndex('push_endpoint_uq').on(t.endpoint), index('push_user_idx').on(t.userId)],
);

// ---------------------------------------------------------------- system
/** Append-only (triggers). Never contains secrets or passwords. */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    at: text('at').notNull().default(now),
    actorId: text('actor_id'),
    actorName: text('actor_name'),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    summary: text('summary').notNull(),
    details: text('details'),
  },
  (t) => [index('audit_at_idx').on(t.at), index('audit_entity_idx').on(t.entity, t.entityId)],
);

export const counters = sqliteTable('counters', {
  name: text('name').primaryKey(),
  value: integer('value').notNull().default(0),
});
