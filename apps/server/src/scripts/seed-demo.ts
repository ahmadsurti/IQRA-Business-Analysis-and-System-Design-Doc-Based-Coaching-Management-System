/**
 * Demo data for client demos and local development: `pnpm seed:demo`.
 *
 * One institute with three batches and 36 students, a year of fees, three weeks of attendance,
 * exams and notices, all relative to today. Everything goes through the same services the API
 * uses (admission, payments, attendance, exams, notices), so the demo exercises real code paths.
 * Deterministic: the same date and seed always give the same data (apart from ids and timestamps).
 *
 * Refuses to run when NODE_ENV=production, and when the database already has a student or a
 * user. `--force` deletes the database file first (it prints what it is deleting).
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  type AuthUser,
  formatDate,
  instituteSchema,
  type PaymentMode,
  studentCreateSchema,
  todayIST,
} from '@iqra/shared';
import Database from 'better-sqlite3';
import { count, eq, isNotNull, type SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { loadConfig } from '../config';
import { type Db, openDatabase, type Sqlite } from '../db/client';
import { runMigrations } from '../db/migrate';
import {
  attendanceSessions,
  batches,
  exams,
  notices,
  payments,
  students,
  users,
} from '../db/schema';
import { audit } from '../lib/audit';
import { ensureCurrentAcademicYear } from '../modules/academics/current-year';
import { createBatch } from '../modules/academics/service';
import { saveAttendance } from '../modules/attendance/service';
import { createExam, publishExam, saveMarks } from '../modules/exams/service';
import { addCharge, recordPayment, voidPayment } from '../modules/fees/service';
import { updateInstitute } from '../modules/institute/service';
import { createNotice } from '../modules/notices/service';
import { createStudentInTx } from '../modules/students/service';
import {
  insertUser,
  normalizeLoginId,
  prepareCredentials,
  toAuthUser,
} from '../modules/users/service';
import {
  addDays,
  createPeople,
  createRng,
  daysBetween,
  earlier,
  isSunday,
  later,
  type Rng,
  type StudentProfile,
  skipSunday,
} from './demo-data';
import {
  drawAbility,
  drawAttendance,
  drawMarks,
  type FeeStyle,
  forceTie,
  type PlannedPayment,
  planPayments,
} from './demo-plan';

const DEMO_SEED = 20261213;
const OWNER = { name: 'Demo Owner', phone: '9000000001', password: 'owner-demo-1' };
const STAFF = { name: 'Demo Teacher', phone: '9000000002', password: 'staff-demo-1' };
const FAMILY_PASSWORD = 'family-demo-1';
/** The first students admitted get a known family password, so the family portal can be shown. */
const DEMO_FAMILIES = 5;
const FEE_DUE_DAY = 5;
const ADMISSION_FEE = 50000;
const ATTENDANCE_DAYS = 21;

interface DemoBatch {
  name: string;
  /** Paise. */
  monthlyFee: number;
  /** Typical age of a student of this class at the start of the year. */
  age: number;
  /** Unit Test 1. */
  subjects: { name: string; maxMarks: number }[];
}
const BATCHES: DemoBatch[] = [
  {
    name: 'Std 8 - Evening',
    monthlyFee: 100000,
    age: 13,
    subjects: [
      { name: 'Mathematics', maxMarks: 50 },
      { name: 'Science', maxMarks: 50 },
      { name: 'English', maxMarks: 50 },
    ],
  },
  {
    name: 'Std 9 - Evening',
    monthlyFee: 120000,
    age: 14,
    subjects: [
      { name: 'Mathematics', maxMarks: 50 },
      { name: 'Science', maxMarks: 50 },
      { name: 'English', maxMarks: 50 },
      { name: 'Social Science', maxMarks: 50 },
    ],
  },
  {
    name: 'Std 10 - Morning',
    monthlyFee: 150000,
    age: 15,
    subjects: [
      { name: 'Mathematics', maxMarks: 80 },
      { name: 'Science', maxMarks: 80 },
      { name: 'English', maxMarks: 80 },
      { name: 'Social Science', maxMarks: 80 },
    ],
  },
];
const MID_TERM_SUBJECTS = [
  { name: 'Mathematics', maxMarks: 100 },
  { name: 'Science', maxMarks: 100 },
  { name: 'English', maxMarks: 100 },
];

// Who pays how. The first five admitted are one of each style, so the five demo family logins
// tell five different stories. Overdue families are always early joiners (they need a history to
// have stopped paying); the six latest joiners are the newcomers.
const FIRST_FIVE: FeeStyle[] = ['onTime', 'bulk', 'overdue', 'partial', 'prepaid'];
const times = (n: number, style: FeeStyle): FeeStyle[] => Array.from({ length: n }, () => style);
const EARLY_REST: FeeStyle[] = [
  ...times(12, 'onTime'),
  ...times(6, 'bulk'),
  ...times(5, 'overdue'),
  'partial',
  'prepaid',
];
const NEWCOMERS: FeeStyle[] = [...times(3, 'onTime'), ...times(2, 'bulk'), 'prepaid'];
const EARLY_COUNT = FIRST_FIVE.length + EARLY_REST.length;

const FEE_STORY: Record<FeeStyle, string> = {
  onTime: 'pays every month, on time',
  bulk: 'pays two or three months at once',
  overdue: 'months overdue, stopped paying',
  partial: 'paid only part of the latest month',
  prepaid: 'paid the rest of the year in advance',
};
// Repeated entries are the weighting.
const MODES: PaymentMode[] = ['cash', 'cash', 'cash', 'cash', 'upi', 'upi', 'upi', 'upi', 'bank'];

export interface SeedOptions {
  /** The clock: "today" is the IST date of this instant. Defaults to the real time. */
  now?: Date;
  /** Same seed and same day, same data. */
  seed?: number;
}

export interface DemoLogin {
  role: 'owner' | 'staff' | 'family';
  loginId: string;
  password: string;
  name: string;
  note: string;
}

export interface DemoSummary {
  today: string;
  academicYear: string;
  counts: {
    batches: number;
    students: number;
    payments: number;
    voidedPayments: number;
    attendanceSessions: number;
    publishedExams: number;
    draftExams: number;
    notices: number;
  };
  logins: DemoLogin[];
}

interface PlannedStudent {
  profile: StudentProfile;
  /** Index into BATCHES. */
  batch: number;
  joinedOn: string;
  style: FeeStyle;
  /** How well they do in exams, 0.4 to 0.95. */
  ability: number;
  chronic: boolean;
  mode: PaymentMode;
}
type DemoStudent = PlannedStudent & { id: string; admissionNo: string };

interface FeeEvent {
  student: DemoStudent;
  payment: PlannedPayment;
  mode: PaymentMode;
  reference: string | null;
  voidReason?: string;
}

/** `minute` minutes past midnight IST on `date`, but never later than the real clock. */
function at(now: Date, date: string, minute: number): Date {
  const hh = String(Math.floor(minute / 60)).padStart(2, '0');
  const mm = String(minute % 60).padStart(2, '0');
  const moment = new Date(`${date}T${hh}:${mm}:00+05:30`);
  return moment < now ? moment : now;
}

// ---------------------------------------------------------------- planning
function planStudents(rng: Rng, startsOn: string, today: string): PlannedStudent[] {
  const span = Math.max(0, daysBetween(startsOn, today));
  const joinedDays = (n: number, from: number, to: number): number[] =>
    Array.from({ length: n }, () => rng.int(from, to)).sort((a, b) => a - b);
  // Most join in the first weeks of the year, a few later on. Early joiners always come first.
  const offsets = [
    ...joinedDays(EARLY_COUNT, 0, Math.min(45, Math.floor(span * 0.2))),
    ...joinedDays(NEWCOMERS.length, Math.floor(span * 0.35), Math.floor(span * 0.75)),
  ];
  const styles = [...FIRST_FIVE, ...rng.shuffle(EARLY_REST), ...rng.shuffle(NEWCOMERS)];
  // Two students who are often away: the first overdue family, and one other early joiner.
  const chronic = new Set([
    FIRST_FIVE.indexOf('overdue'),
    rng.int(FIRST_FIVE.length, EARLY_COUNT - 1),
  ]);
  const nextProfile = createPeople(rng);
  const startYear = Number(startsOn.slice(0, 4));

  return offsets.map((offset, i) => {
    const batch = i % BATCHES.length;
    return {
      profile: nextProfile(startYear - BATCHES[batch]!.age - 1),
      batch,
      joinedOn: addDays(startsOn, offset),
      style: styles[i]!,
      ability: drawAbility(rng),
      chronic: chronic.has(i),
      mode: rng.pick(MODES),
    };
  });
}

// ---------------------------------------------------------------- steps
const tally = (db: Db, table: SQLiteTable, where?: SQL): number =>
  db.select({ n: count() }).from(table).where(where).get()!.n;

function assertEmpty(db: Db): void {
  const [studentRows, userRows] = [tally(db, students), tally(db, users)];
  if (studentRows + userRows > 0) {
    throw new Error(
      `The database already has ${studentRows} students and ${userRows} users. Demo data only loads into an empty database.`,
    );
  }
}

async function createLogins(db: Db): Promise<{ owner: AuthUser; staff: AuthUser }> {
  const [ownerKey, staffKey] = await Promise.all([
    prepareCredentials(OWNER.password),
    prepareCredentials(STAFF.password),
  ]);
  return db.transaction((tx) => {
    const create = (
      role: 'owner' | 'staff',
      login: { name: string; phone: string },
      passwordHash: string,
    ): AuthUser => {
      const user = insertUser(tx, {
        role,
        loginId: login.phone,
        name: login.name,
        passwordHash,
        mustChangePassword: false,
      });
      audit(
        tx,
        { id: null, name: 'Demo seed' },
        {
          action: 'user.created',
          entity: 'user',
          entityId: user.id,
          summary: `Created ${role} login for ${user.name} (${user.loginId})`,
          details: { role },
        },
      );
      return toAuthUser(user);
    };
    return {
      owner: create('owner', OWNER, ownerKey.passwordHash),
      staff: create('staff', STAFF, staffKey.passwordHash),
    };
  });
}

/** Admits everyone in one transaction, in joining order, so admission numbers follow join dates. */
async function admit(
  db: Db,
  owner: AuthUser,
  planned: PlannedStudent[],
  batchIds: string[],
  now: Date,
): Promise<DemoStudent[]> {
  const credentials = await Promise.all(
    planned.map((_, i) => prepareCredentials(i < DEMO_FAMILIES ? FAMILY_PASSWORD : undefined)),
  );
  return db.transaction((tx) =>
    planned.map((student, i) => {
      const input = studentCreateSchema.parse({
        ...student.profile,
        joinedOn: student.joinedOn,
        batchId: batchIds[student.batch],
      });
      const created = createStudentInTx(
        tx,
        input,
        credentials[i]!,
        owner,
        at(now, student.joinedOn, 600),
      );
      if (i < DEMO_FAMILIES) {
        tx.update(users)
          .set({ mustChangePassword: false })
          .where(eq(users.loginId, normalizeLoginId(created.admissionNo)))
          .run();
      }
      return { ...student, id: created.id, admissionNo: created.admissionNo };
    }),
  );
}

function recordFees(
  db: Db,
  owner: AuthUser,
  people: DemoStudent[],
  ctx: { rng: Rng; now: Date; today: string; lastPeriod: string },
): void {
  const { rng, now, today, lastPeriod } = ctx;
  // One newcomer is charged an admission fee, and pays it with their first payment.
  const charged = people.slice(EARLY_COUNT).find((s) => s.style === 'onTime');
  if (charged) {
    addCharge(
      db,
      charged.id,
      { label: 'Admission fee', amount: ADMISSION_FEE, dueOn: charged.joinedOn },
      owner,
      at(now, charged.joinedOn, 605),
    );
  }

  const events: FeeEvent[] = [];
  for (const student of people) {
    const plan = planPayments(
      student.style,
      {
        joinedOn: student.joinedOn,
        today,
        fee: BATCHES[student.batch]!.monthlyFee,
        dueDay: FEE_DUE_DAY,
        lastPeriod,
      },
      rng,
    );
    if (student === charged && plan[0]) {
      plan[0] = {
        ...plan[0],
        amount: plan[0].amount + ADMISSION_FEE,
        note: 'Includes admission fee',
      };
    }
    for (const payment of plan) {
      const mode = rng.chance(0.15) ? rng.pick(MODES) : student.mode;
      // A few UPI payments carry the transaction id; most are entered without one.
      const reference =
        mode === 'upi' && rng.chance(0.1) ? String(rng.int(100000000000, 999999999999)) : null;
      events.push({ student, payment, mode, reference });
    }
  }

  // Someone enters a receipt twice; the owner spots it and voids the second.
  const settled = events.filter((e) => e.student.style === 'onTime' && e.payment.date < today);
  const original = settled[Math.floor(settled.length / 4)];
  if (original) {
    events.splice(events.indexOf(original) + 1, 0, {
      ...original,
      voidReason: 'Entered twice by mistake',
    });
  }

  // Chronological (the sort is stable, so a duplicate stays after its original), so receipt
  // numbers rise with the date like a real receipt book.
  const byDate = (a: FeeEvent, b: FeeEvent) =>
    Number(a.payment.date > b.payment.date) - Number(a.payment.date < b.payment.date) ||
    people.indexOf(a.student) - people.indexOf(b.student);
  const perDay = new Map<string, number>();
  for (const event of events.sort(byDate)) {
    const { date, amount, note } = event.payment;
    const minute = 600 + 9 * (perDay.get(date) ?? 0);
    perDay.set(date, (perDay.get(date) ?? 0) + 1);
    const { payment } = recordPayment(
      db,
      {
        studentId: event.student.id,
        amount,
        paidOn: date,
        mode: event.mode,
        reference: event.reference,
        note,
      },
      owner,
      at(now, date, minute),
    );
    if (event.voidReason) {
      voidPayment(db, payment.id, event.voidReason, owner, at(now, date, minute + 20));
    }
  }
}

function markAttendance(
  db: Db,
  teacher: AuthUser,
  people: DemoStudent[],
  batchIds: string[],
  ctx: { rng: Rng; now: Date; today: string },
): void {
  const { rng, now, today } = ctx;
  const days = Array.from({ length: ATTENDANCE_DAYS }, (_, i) =>
    addDays(today, i + 1 - ATTENDANCE_DAYS),
  ).filter((date) => !isSunday(date));
  for (const date of days) {
    for (const batch of BATCHES.keys()) {
      const marks = people
        .filter((s) => s.batch === batch && s.joinedOn <= date)
        .map((s) => ({ studentId: s.id, status: drawAttendance(rng, s.chronic) }));
      if (marks.length === 0) continue;
      // The teacher takes attendance on the day itself, as in real life.
      saveAttendance(
        db,
        { batchId: batchIds[batch]!, date, slot: 1, title: null, marks },
        teacher,
        at(now, date, 18 * 60),
      );
    }
  }
}

function holdExams(
  db: Db,
  teacher: AuthUser,
  people: DemoStudent[],
  batchIds: string[],
  ctx: { rng: Rng; now: Date; today: string; span: number },
): void {
  const { rng, now, today, span } = ctx;
  const rosterOf = (batch: number) => people.filter((s) => s.batch === batch);

  const unitTestOn: string[] = [];
  for (const [b, batch] of BATCHES.entries()) {
    const roster = rosterOf(b);
    // Unit Test 1 was held some weeks ago, once everyone in the batch had joined.
    const heldOn = roster.reduce(
      (date, s) => later(date, s.joinedOn),
      addDays(today, -Math.ceil(span * 0.18)),
    );
    unitTestOn.push(heldOn);

    const exam = createExam(db, teacher, {
      batchId: batchIds[b]!,
      title: 'Unit Test 1',
      heldOn,
      subjects: batch.subjects,
    });
    const scores = roster.map((s) =>
      batch.subjects.map((subject) => drawMarks(rng, s.ability, subject.maxMarks)),
    );
    // One student missed one paper; two others finished level on total.
    const absent = {
      student: rng.int(0, roster.length - 1),
      subject: rng.int(0, batch.subjects.length - 1),
    };
    forceTie(
      scores,
      batch.subjects.map((subject) => subject.maxMarks),
      absent.student,
    );
    saveMarks(
      db,
      teacher,
      exam.exam.id,
      roster.flatMap((s, i) =>
        exam.subjects.map((subject, j) => {
          const missed = i === absent.student && j === absent.subject;
          return {
            examSubjectId: subject.id,
            studentId: s.id,
            marks: missed ? null : scores[i]![j]!,
            absent: missed,
          };
        }),
      ),
      at(now, heldOn, 17 * 60),
    );
    const resultsOn = earlier(addDays(heldOn, 2), today);
    publishExam(db, teacher, exam.exam.id, at(now, resultsOn, 19 * 60));
  }

  // The Std 10 mid-term is still being marked: Maths for everyone, Science for some, English not yet.
  const std10 = BATCHES.length - 1;
  const heldOn = later(addDays(today, -3), unitTestOn[std10]!);
  const midTerm = createExam(db, teacher, {
    batchId: batchIds[std10]!,
    title: 'Mid-term',
    heldOn,
    subjects: MID_TERM_SUBJECTS,
  });
  const [maths, science] = midTerm.subjects;
  saveMarks(
    db,
    teacher,
    midTerm.exam.id,
    rosterOf(std10).flatMap((s, i) =>
      [maths!, ...(i < 8 ? [science!] : [])].map((subject) => ({
        examSubjectId: subject.id,
        studentId: s.id,
        marks: drawMarks(rng, s.ability, subject.maxMarks),
        absent: false,
      })),
    ),
    at(now, today, 11 * 60),
  );
}

function postNotices(
  db: Db,
  owner: AuthUser,
  teacher: AuthUser,
  std10BatchId: string,
  ctx: { now: Date; today: string },
): void {
  const { now, today } = ctx;
  const holiday = skipSunday(addDays(today, 6));
  const revision = skipSunday(addDays(today, 3));
  const meeting = addDays(today, -8);
  createNotice(
    db,
    {
      title: `Holiday on ${formatDate(holiday)}`,
      body: `The centre will be closed on ${formatDate(holiday)} for a public holiday. Classes resume the next day.`,
      audience: 'all',
      batchId: null,
      pinned: true,
      expiresOn: holiday,
    },
    owner,
    at(now, addDays(today, -1), 10 * 60),
  );
  createNotice(
    db,
    {
      title: 'Mid-term revision class',
      body: `Extra revision class for the Mid-term on ${formatDate(revision)} at 7:00 AM. Please bring your Unit Test 1 answer sheets.`,
      audience: 'batch',
      batchId: std10BatchId,
      pinned: false,
      expiresOn: revision,
    },
    teacher,
    at(now, addDays(today, -2), 12 * 60),
  );
  // Already expired: owners and staff still see it (flagged), families do not.
  createNotice(
    db,
    {
      title: 'Parent-teacher meeting',
      body: `Parent-teacher meeting on ${formatDate(meeting)} at 5:00 PM. Please attend to discuss your child's progress.`,
      audience: 'all',
      batchId: null,
      pinned: false,
      expiresOn: meeting,
    },
    owner,
    at(now, addDays(today, -20), 10 * 60),
  );
}

// ---------------------------------------------------------------- seed
/**
 * Loads the demo institute into an empty, migrated database. Throws, having written nothing,
 * when the database already has a student or a user. A failure part-way leaves a partial
 * demo behind: delete the database and run again.
 */
export async function seedDemo(db: Db, options: SeedOptions = {}): Promise<DemoSummary> {
  const now = options.now ?? new Date();
  const today = todayIST(now);
  const rng = createRng(options.seed ?? DEMO_SEED);
  assertEmpty(db);
  const year = ensureCurrentAcademicYear(db, today);
  if (today < year.startsOn || today > year.endsOn) {
    throw new Error(`Today (${today}) is outside the current academic year ${year.label}.`);
  }
  const span = daysBetween(year.startsOn, today);

  const { owner, staff } = await createLogins(db);
  updateInstitute(
    db,
    owner,
    instituteSchema.parse({
      name: 'IQRA Coaching Classes',
      tagline: 'Learn. Grow. Succeed.',
      phone: '9000012345',
      address: 'Shop 4, Shivaji Chowk, Nashik, Maharashtra 422001',
      receiptPrefix: 'IQRA',
      admissionPrefix: 'IQ',
      feeDueDay: FEE_DUE_DAY,
      upiId: 'iqra.demo@upi',
    }),
    now,
  );
  const batchIds = BATCHES.map(
    (batch) =>
      createBatch(db, owner, {
        academicYearId: year.id,
        name: batch.name,
        monthlyFee: batch.monthlyFee,
        active: true,
      }).id,
  );

  const people = await admit(db, owner, planStudents(rng, year.startsOn, today), batchIds, now);
  recordFees(db, owner, people, { rng, now, today, lastPeriod: year.endsOn.slice(0, 7) });
  markAttendance(db, staff, people, batchIds, { rng, now, today });
  holdExams(db, staff, people, batchIds, { rng, now, today, span });
  postNotices(db, owner, staff, batchIds.at(-1)!, { now, today });

  return {
    today,
    academicYear: year.label,
    counts: {
      batches: tally(db, batches),
      students: tally(db, students),
      payments: tally(db, payments),
      voidedPayments: tally(db, payments, isNotNull(payments.voidedAt)),
      attendanceSessions: tally(db, attendanceSessions),
      publishedExams: tally(db, exams, eq(exams.status, 'published')),
      draftExams: tally(db, exams, eq(exams.status, 'draft')),
      notices: tally(db, notices),
    },
    logins: [
      { role: 'owner', loginId: OWNER.phone, password: OWNER.password, name: OWNER.name, note: '' },
      { role: 'staff', loginId: STAFF.phone, password: STAFF.password, name: STAFF.name, note: '' },
      ...people.slice(0, DEMO_FAMILIES).map(
        (s): DemoLogin => ({
          role: 'family',
          loginId: s.admissionNo,
          password: FAMILY_PASSWORD,
          name: `${s.profile.name} (${BATCHES[s.batch]!.name})`,
          note: FEE_STORY[s.style],
        }),
      ),
    ],
  };
}

// ---------------------------------------------------------------- command line
/** What is in a database file, read without running migrations or changing anything. */
function countRows(path: string): { students: number; users: number } {
  const sqlite = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const rows = (table: 'students' | 'users'): number =>
      sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
        ? (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
        : 0;
    return { students: rows('students'), users: rows('users') };
  } finally {
    sqlite.close();
  }
}

/** A short human summary: counts first, then who to sign in as. */
export function summaryLines({ today, academicYear, counts: c, logins }: DemoSummary): string[] {
  const table = [
    ['ROLE', 'LOGIN ID', 'PASSWORD', 'NAME', 'FEES'],
    ...logins.map((l) => [l.role, l.loginId, l.password, l.name, l.note]),
  ];
  const widths = table[0]!.map((_, col) => Math.max(...table.map((row) => row[col]!.length)));
  const familyLogins = logins.filter((l) => l.role === 'family').length;
  return [
    `Demo data loaded: today is ${today}, academic year ${academicYear}.`,
    `  ${c.batches} batches, ${c.students} students, ${c.payments} payments (${c.voidedPayments} voided)`,
    `  ${c.attendanceSessions} attendance sessions, ${c.publishedExams} published and ${c.draftExams} draft exams, ${c.notices} notices`,
    '',
    'Sign in as:',
    ...table.map((row) =>
      row
        .map((cell, col) => cell.padEnd(widths[col]!))
        .join('  ')
        .trimEnd(),
    ),
    '',
    `The other ${c.students - familyLogins} family logins have random passwords: reset one from the student's page.`,
  ];
}

/** Returns the process exit code. `env` is injectable so tests can point it at a temp database. */
export async function run(
  args: string[],
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  let opened: { db: Db; sqlite: Sqlite } | undefined;
  try {
    const { values } = parseArgs({ args, options: { force: { type: 'boolean' } } });
    const config = loadConfig(env);
    if (config.NODE_ENV === 'production') {
      throw new Error('Refusing to load demo data when NODE_ENV=production.');
    }

    const path = config.DATABASE_PATH;
    const existing = existsSync(path) ? countRows(path) : null;
    if (existing && existing.students + existing.users > 0) {
      const has = `${existing.students} students and ${existing.users} users`;
      if (!values.force) {
        throw new Error(
          `${path} already has ${has}. Demo data only loads into an empty database; run again with --force to delete it first.`,
        );
      }
      console.log(`--force: deleting ${path} (and its -wal and -shm files), which has ${has}.`);
      console.log('Stop the API server first if it is running.');
      for (const file of [path, `${path}-wal`, `${path}-shm`]) rmSync(file, { force: true });
    }

    mkdirSync(dirname(path), { recursive: true });
    opened = openDatabase(path);
    runMigrations(opened.db, opened.sqlite);
    for (const line of summaryLines(await seedDemo(opened.db))) console.log(line);
    return 0;
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    opened?.sqlite.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2));
}
