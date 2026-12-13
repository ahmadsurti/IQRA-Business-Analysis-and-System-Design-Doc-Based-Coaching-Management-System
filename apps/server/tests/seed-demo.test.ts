import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExamResults, FeeStatement, Notice } from '@iqra/shared';
import Database from 'better-sqlite3';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Db, openDatabase } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import {
  attendanceMarks,
  attendanceSessions,
  auditLog,
  batches,
  counters,
  enrollments,
  examMarks,
  examSubjects,
  exams,
  feeCharges,
  notices,
  payments,
  students,
  users,
} from '../src/db/schema';
import { useFastPasswordHashingForTests } from '../src/lib/crypto';
import { getExamDetail, getExamResults } from '../src/modules/exams/service';
import { getFeeStatement } from '../src/modules/fees/service';
import { getInstitute } from '../src/modules/institute/service';
import { addDays, createRng } from '../src/scripts/demo-data';
import { forceTie, planPayments } from '../src/scripts/demo-plan';
import { type DemoSummary, run, seedDemo, summaryLines } from '../src/scripts/seed-demo';
import { createTestContext, type TestContext } from './helpers';
import { seedOwner } from './seed';

useFastPasswordHashingForTests();

/* Test clock: Monday 14 Dec 2026, 12:00 IST. Academic year 2026-27, fees due on the 5th. */
const TODAY = '2026-12-14';
const WINDOW = [
  '2026-11-24',
  '2026-11-25',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28', // 29 Nov is a Sunday
  '2026-11-30',
  '2026-12-01',
  '2026-12-02',
  '2026-12-03',
  '2026-12-04',
  '2026-12-05', // 6 Dec is a Sunday
  '2026-12-07',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-11',
  '2026-12-12', // 13 Dec is a Sunday
  '2026-12-14',
];

async function signIn(ctx: TestContext, loginId: string, password: string) {
  const res = await ctx.http().post('/api/auth/login', { loginId, password });
  return { res, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0]! };
}

const login = (summary: DemoSummary, role: string, nth = 0) =>
  summary.logins.filter((l) => l.role === role)[nth]!;

/** A seeded world plus everything the tests keep asking about it. */
async function seeded() {
  const ctx = createTestContext();
  const summary = await seedDemo(ctx.db, { now: ctx.now() });
  const people = ctx.db.select().from(students).orderBy(students.admissionNo).all();
  const batchRows = ctx.db.select().from(batches).orderBy(batches.name).all();
  return { ctx, summary, people, batchRows };
}

describe('seedDemo', () => {
  let world: Awaited<ReturnType<typeof seeded>>;
  beforeAll(async () => {
    world = await seeded();
  }, 60_000);

  const statements = (): FeeStatement[] =>
    world.people.map((s) => getFeeStatement(world.ctx.db, s.id, world.ctx.now()));
  const batchName = (id: string) => world.batchRows.find((b) => b.id === id)!.name;

  // ---------------------------------------------------------------- people
  it('sets up the institute, the batches and 36 students', () => {
    const { ctx, summary, people, batchRows } = world;
    expect(getInstitute(ctx.db)).toEqual({
      name: 'IQRA Coaching Classes',
      tagline: 'Learn. Grow. Succeed.',
      phone: expect.stringMatching(/^90000\d{5}$/),
      address: expect.any(String),
      receiptPrefix: 'IQRA',
      admissionPrefix: 'IQ',
      feeDueDay: 5,
      upiId: 'iqra.demo@upi',
    });
    expect(summary.academicYear).toBe('2026-27');
    expect(summary.counts).toMatchObject({
      batches: 3,
      students: 36,
      voidedPayments: 1,
      publishedExams: 3,
      draftExams: 1,
      notices: 3,
    });

    expect(batchRows.map((b) => [b.name, b.monthlyFee, b.active])).toEqual([
      ['Std 10 - Morning', 150000, true],
      ['Std 8 - Evening', 100000, true],
      ['Std 9 - Evening', 120000, true],
    ]);
    for (const batch of batchRows) {
      const roster = ctx.db
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.batchId, batch.id), eq(enrollments.status, 'active')))
        .all();
      expect(roster).toHaveLength(12);
    }

    expect(people.map((s) => s.admissionNo)).toEqual(
      Array.from({ length: 36 }, (_, i) => `IQ${String(i + 1).padStart(4, '0')}`),
    );
    expect(people.every((s) => s.status === 'active')).toBe(true);
    expect(new Set(people.map((s) => s.name)).size).toBe(36);
    // Joined across the start of the year, never in the future, and admission order follows it.
    for (const s of people) expect(s.joinedOn >= '2026-04-01' && s.joinedOn <= TODAY).toBe(true);
    const joined = people.map((s) => s.joinedOn);
    expect(joined).toEqual([...joined].sort());
    expect(people.filter((s) => s.joinedOn <= '2026-05-31').length).toBeGreaterThanOrEqual(25);
    expect(people.filter((s) => s.joinedOn >= '2026-06-30').length).toBeGreaterThanOrEqual(3);
  });

  it('only uses fake 90000xxxxx phone numbers, and never twice', () => {
    const numbers = world.people.flatMap((s) =>
      [s.fatherPhone, s.motherPhone, s.altPhone].filter((p): p is string => p !== null),
    );
    expect(numbers.length).toBeGreaterThanOrEqual(36);
    for (const number of numbers) expect(number).toMatch(/^90000\d{5}$/);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers).not.toContain('9000000001');
    expect(numbers).not.toContain('9000000002');
    for (const s of world.people) {
      expect(s.fatherPhone).not.toBeNull();
      expect(s.school).toBeTruthy();
      expect(s.dob).toBeTruthy();
      expect(['father', 'mother']).toContain(s.primaryContact);
    }
  });

  it('creates an owner, a teacher and a family login per student', async () => {
    const { ctx, summary } = world;
    const roles = ctx.db
      .select({ role: users.role, n: sql<number>`count(*)` })
      .from(users)
      .groupBy(users.role)
      .all();
    expect(Object.fromEntries(roles.map((r) => [r.role, r.n]))).toEqual({
      owner: 1,
      staff: 1,
      family: 36,
    });

    expect(summary.logins.map((l) => [l.role, l.loginId, l.password])).toEqual([
      ['owner', '9000000001', 'owner-demo-1'],
      ['staff', '9000000002', 'staff-demo-1'],
      ['family', 'IQ0001', 'family-demo-1'],
      ['family', 'IQ0002', 'family-demo-1'],
      ['family', 'IQ0003', 'family-demo-1'],
      ['family', 'IQ0004', 'family-demo-1'],
      ['family', 'IQ0005', 'family-demo-1'],
    ]);
    for (const l of summary.logins) {
      const { res } = await signIn(ctx, l.loginId, l.password);
      expect(res.status).toBe(200);
      expect(res.json.user).toMatchObject({ role: l.role, mustChangePassword: false });
    }

    // Only the first five known passwords exist; the sixth family must be reset by the owner.
    const sixth = await signIn(ctx, 'IQ0006', 'family-demo-1');
    expect(sixth.res.status).toBe(401);
    const row = ctx.db.select().from(users).where(eq(users.loginId, 'iq0006')).get()!;
    expect(row.mustChangePassword).toBe(true);
  });

  // ---------------------------------------------------------------- fees
  it('numbers receipts from 1 with no gaps and no duplicates, in date order', () => {
    const { ctx } = world;
    const rows = ctx.db.select().from(payments).orderBy(payments.receiptNo).all();
    expect(rows.length).toBe(world.summary.counts.payments);
    expect(rows.map((p) => p.receiptNo)).toEqual(
      rows.map((_, i) => `IQRA-${String(i + 1).padStart(5, '0')}`),
    );
    expect(ctx.db.select().from(counters).where(eq(counters.name, 'receipt')).get()!.value).toBe(
      rows.length,
    );
    const dates = rows.map((p) => p.paidOn);
    expect(dates).toEqual([...dates].sort());
  });

  it('records realistic payments: past dates, mixed modes, a few UPI references', () => {
    const { ctx, people } = world;
    const joinedOn = new Map(people.map((s) => [s.id, s.joinedOn]));
    const rows = ctx.db.select().from(payments).all();
    for (const p of rows) {
      expect(p.paidOn <= TODAY).toBe(true);
      expect(p.paidOn >= joinedOn.get(p.studentId)!).toBe(true);
      expect(p.createdAt <= ctx.now().toISOString()).toBe(true);
      expect(p.amount % 10000).toBe(0); // whole 100 rupees; 50 for a part payment
      if (p.reference) expect(p.mode).toBe('upi');
    }
    expect(new Set(rows.map((p) => p.mode))).toEqual(new Set(['cash', 'upi', 'bank']));
    const references = rows.filter((p) => p.reference !== null).length;
    expect(references).toBeGreaterThanOrEqual(1);
    expect(references).toBeLessThanOrEqual(8);
    // Spread over the whole year, not bunched up.
    expect(new Set(rows.map((p) => p.paidOn.slice(0, 7))).size).toBeGreaterThanOrEqual(8);
  });

  it('has one voided payment, with a reason, that no longer counts', () => {
    const { ctx } = world;
    const voided = ctx.db.select().from(payments).where(isNotNull(payments.voidedAt)).all();
    expect(voided).toHaveLength(1);
    const [bad] = voided;
    expect(bad!.voidReason).toBe('Entered twice by mistake');
    // It really is a twin: the same student paid the same amount the same day, earlier.
    const twins = ctx.db
      .select()
      .from(payments)
      .where(and(eq(payments.studentId, bad!.studentId), eq(payments.paidOn, bad!.paidOn)))
      .all();
    expect(twins).toHaveLength(2);
    expect(twins.every((p) => p.amount === bad!.amount)).toBe(true);
    expect(twins.find((p) => !p.voidedAt)!.receiptNo < bad!.receiptNo).toBe(true);

    const statement = getFeeStatement(ctx.db, bad!.studentId, ctx.now());
    expect(statement.payments.filter((p) => p.voided)).toHaveLength(1);
    const counted = statement.payments.filter((p) => !p.voided).reduce((s, p) => s + p.amount, 0);
    expect(statement.summary.paid).toBe(counted);
  });

  it('charges one student an admission fee and they have paid it', () => {
    const { ctx } = world;
    const oneOffs = ctx.db.select().from(feeCharges).where(sql`${feeCharges.period} IS NULL`).all();
    expect(oneOffs).toHaveLength(1);
    const [fee] = oneOffs;
    expect(fee).toMatchObject({ label: 'Admission fee', amount: 50000 });
    const student = world.people.find((s) => s.id === fee!.studentId)!;
    expect(fee!.dueOn).toBe(student.joinedOn);

    const statement = getFeeStatement(ctx.db, student.id, ctx.now());
    expect(statement.lines.find((l) => l.label === 'Admission fee')).toMatchObject({
      status: 'paid',
      remaining: 0,
    });
    expect(statement.payments.at(-1)!.note).toBe('Includes admission fee');
  });

  it('leaves each family in the fee state the story calls for', () => {
    const all = statements();
    for (const s of all) {
      expect(s.summary.outstanding).toBeGreaterThanOrEqual(0);
      expect(s.summary.advance).toBeGreaterThanOrEqual(0);
    }

    // Three paid the whole year up front.
    const prepaid = all.filter((s) => s.summary.paidThrough === '2027-03');
    expect(prepaid).toHaveLength(3);
    for (const s of prepaid) expect(s.summary.advance).toBeGreaterThan(0);

    // Six are 2-4 months behind and have not paid for a long while.
    const behind = all.filter((s) => s.summary.overdueMonths >= 2);
    expect(behind).toHaveLength(6);
    for (const s of behind) {
      expect(s.summary.overdueMonths).toBeLessThanOrEqual(4);
      expect(s.summary.outstanding).toBeGreaterThan(0);
      const lastPaid = s.payments.filter((p) => !p.voided)[0]!.paidOn;
      expect(lastPaid < addDays(TODAY, -45)).toBe(true);
    }

    // Two paid only part of a month.
    const partial = all.filter((s) => s.lines.some((l) => l.status === 'partial'));
    expect(partial).toHaveLength(2);
    for (const s of partial) expect(s.summary.outstanding).toBeGreaterThan(0);

    // Everyone else (about three quarters) is square, ahead or at most a month behind.
    const square = all.filter((s) => s.summary.outstanding === 0);
    expect(square.length).toBeGreaterThanOrEqual(20);
    const monthly = all.filter(
      (s) => s.payments.length >= 8 && s.summary.outstanding === 0 && s.summary.advance === 0,
    );
    expect(monthly.length).toBeGreaterThanOrEqual(12); // the ~40% who pay every month on time
  });

  it('matches what the owner sees on the dues list and dashboard', async () => {
    const { ctx, summary } = world;
    const owner = login(summary, 'owner');
    const { cookie } = await signIn(ctx, owner.loginId, owner.password);
    const dues = await ctx.http(cookie).get('/api/fees/dues');
    expect(dues.status).toBe(200);
    const owing = statements().filter((s) => s.summary.outstanding > 0);
    expect(dues.json.items).toHaveLength(owing.length);
    expect(dues.json.totals.outstanding).toBe(owing.reduce((s, x) => s + x.summary.outstanding, 0));
    const amounts: number[] = dues.json.items.map((i: { outstanding: number }) => i.outstanding);
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));

    const dash = await ctx.http(cookie).get('/api/fees/dashboard');
    expect(dash.json.today).toBe(TODAY);
    expect(dash.json.studentsWithDues).toBe(owing.length);
    expect(dash.json.collectedThisMonth).toBeGreaterThan(0);
  });

  // ---------------------------------------------------------------- attendance
  it('has one session per batch per day for the last 21 days, minus Sundays', () => {
    const { ctx } = world;
    const sessions = ctx.db.select().from(attendanceSessions).all();
    expect(sessions).toHaveLength(WINDOW.length * 3);
    expect(new Set(sessions.map((s) => s.date))).toEqual(new Set(WINDOW));
    expect(sessions.every((s) => s.slot === 1)).toBe(true);
    for (const date of WINDOW) {
      expect(new Set(sessions.filter((s) => s.date === date).map((s) => s.batchId)).size).toBe(3);
    }
    const teacher = ctx.db.select().from(users).where(eq(users.role, 'staff')).get()!;
    expect(sessions.every((s) => s.takenBy === teacher.id)).toBe(true);
  });

  it('only marks students who were enrolled in that batch by then', () => {
    const { ctx, people } = world;
    const joinedOn = new Map(people.map((s) => [s.id, s.joinedOn]));
    const sessions = new Map(
      ctx.db
        .select()
        .from(attendanceSessions)
        .all()
        .map((s) => [s.id, s]),
    );
    const active = new Set(
      ctx.db
        .select()
        .from(enrollments)
        .where(eq(enrollments.status, 'active'))
        .all()
        .map((e) => `${e.studentId}:${e.batchId}`),
    );
    const marks = ctx.db.select().from(attendanceMarks).all();
    expect(marks.length).toBeGreaterThan(36 * 15);
    for (const m of marks) {
      const session = sessions.get(m.sessionId)!;
      expect(active.has(`${m.studentId}:${session.batchId}`)).toBe(true);
      expect(joinedOn.get(m.studentId)! <= session.date).toBe(true);
    }
  });

  it('is about 88% present, 6% absent, with a few late and excused and two chronic absentees', () => {
    const { ctx } = world;
    const marks = ctx.db.select().from(attendanceMarks).all();
    const share = (status: string) =>
      marks.filter((m) => m.status === status).length / marks.length;
    expect(share('P')).toBeGreaterThan(0.84);
    expect(share('P')).toBeLessThan(0.92);
    expect(share('A')).toBeGreaterThan(0.04);
    expect(share('A')).toBeLessThan(0.09);
    expect(share('L')).toBeGreaterThan(0);
    expect(share('E')).toBeGreaterThan(0);

    const days = new Map<string, { absent: number; total: number }>();
    for (const m of marks) {
      const tally = days.get(m.studentId) ?? { absent: 0, total: 0 };
      tally.total++;
      if (m.status === 'A') tally.absent++;
      days.set(m.studentId, tally);
    }
    const chronic = [...days.values()].filter((d) => d.absent / d.total >= 0.4);
    expect(chronic).toHaveLength(2);
  });

  it('took attendance on the day itself, never as a past-date override', () => {
    const actions = world.ctx.db.select({ action: auditLog.action }).from(auditLog).all();
    expect(actions.filter((a) => a.action === 'attendance.saved')).toHaveLength(WINDOW.length * 3);
    expect(actions.some((a) => a.action === 'attendance.overridden')).toBe(false);
  });

  it('shows up in the roster, overview and a family view of the API', async () => {
    const { ctx, summary, batchRows, people } = world;
    const teacher = login(summary, 'staff');
    const { cookie } = await signIn(ctx, teacher.loginId, teacher.password);

    const overview = await ctx.http(cookie).get(`/api/attendance/overview?date=${TODAY}`);
    expect(overview.status).toBe(200);
    for (const b of overview.json.batches) {
      expect(b).toMatchObject({ studentCount: 12, marked: true });
      expect(b.present + b.absent + b.late + b.excused).toBe(12);
    }

    const roster = await ctx
      .http(cookie)
      .get(`/api/attendance/roster?batchId=${batchRows[0]!.id}&date=${TODAY}`);
    expect(roster.json).toMatchObject({ editable: true, lockedReason: null });
    expect(roster.json.students).toHaveLength(12);
    expect(roster.json.students.every((s: { status: string | null }) => s.status !== null)).toBe(
      true,
    );

    const family = login(summary, 'family', 0);
    const parent = await signIn(ctx, family.loginId, family.password);
    const own = people.find((s) => s.admissionNo === family.loginId)!;
    const month = await ctx
      .http(parent.cookie)
      .get(`/api/students/${own.id}/attendance?month=2026-12`);
    expect(month.status).toBe(200);
    expect(month.json.totals.total).toBeGreaterThan(5);
    const other = people.find((s) => s.admissionNo === 'IQ0006')!;
    expect(
      (await ctx.http(parent.cookie).get(`/api/students/${other.id}/attendance?month=2026-12`))
        .status,
    ).toBe(404);
  });

  // ---------------------------------------------------------------- exams
  const examsOf = (status: 'published' | 'draft') =>
    world.ctx.db.select().from(exams).where(eq(exams.status, status)).all();

  it('has a published Unit Test 1 for every batch and a draft Std 10 Mid-term', () => {
    const published = examsOf('published');
    expect(published.map((e) => e.title)).toEqual(['Unit Test 1', 'Unit Test 1', 'Unit Test 1']);
    expect(new Set(published.map((e) => e.batchId)).size).toBe(3);
    const subjectCounts = published
      .map((e) => [batchName(e.batchId), getExamDetail(world.ctx.db, e.id).subjects.length])
      .sort();
    expect(subjectCounts).toEqual([
      ['Std 10 - Morning', 4],
      ['Std 8 - Evening', 3],
      ['Std 9 - Evening', 4],
    ]);
    for (const e of published) {
      expect(e.publishedAt).not.toBeNull();
      expect(e.heldOn <= TODAY).toBe(true);
      // Held after the last student of the batch had joined, so nobody sat an exam before admission.
      const roster = world.people.filter((s) =>
        world.ctx.db
          .select()
          .from(enrollments)
          .where(and(eq(enrollments.studentId, s.id), eq(enrollments.batchId, e.batchId)))
          .get(),
      );
      expect(roster.every((s) => s.joinedOn <= e.heldOn)).toBe(true);
    }

    const [draft, ...rest] = examsOf('draft');
    expect(rest).toEqual([]);
    expect(draft).toMatchObject({ title: 'Mid-term', publishedAt: null });
    expect(batchName(draft!.batchId)).toBe('Std 10 - Morning');
  });

  it('ranks every published exam: a tie, one absentee, standard competition ranking', () => {
    for (const exam of examsOf('published')) {
      const results = getExamResults(world.ctx.db, exam.id);
      const totals = results.rows.map((r) => r.total);
      expect(results.stats.count).toBe(12);
      for (const row of results.rows) {
        expect(row.rank).toBe(1 + totals.filter((t) => t > row.total).length);
      }
      const ranks = results.rows.map((r) => r.rank);
      expect(new Set(ranks).size).toBeLessThan(ranks.length); // someone shares a rank
      expect(ranks).toContain(1);

      const cells = getExamDetail(world.ctx.db, exam.id).students.flatMap((s) =>
        Object.values(s.marks),
      );
      expect(cells.filter((c) => c.absent)).toHaveLength(1);
      expect(cells.filter((c) => c.marks !== null).length).toBeGreaterThan(30);
      for (const r of results.rows) {
        for (const p of r.perSubject) {
          if (p.marks !== null) {
            expect(p.marks).toBeGreaterThanOrEqual(0);
            expect(p.marks).toBeLessThanOrEqual(p.maxMarks);
          }
        }
      }
    }
  });

  it('leaves the Mid-term draft partly marked', () => {
    const [draft] = examsOf('draft');
    const subjects = world.ctx.db
      .select()
      .from(examSubjects)
      .where(eq(examSubjects.examId, draft!.id))
      .orderBy(examSubjects.sortOrder)
      .all();
    expect(subjects.map((s) => s.name)).toEqual(['Mathematics', 'Science', 'English']);
    const entered = subjects.map(
      (s) =>
        world.ctx.db
          .select()
          .from(examMarks)
          .where(and(eq(examMarks.examSubjectId, s.id), isNotNull(examMarks.marks)))
          .all().length,
    );
    expect(entered[0]).toBe(12);
    expect(entered[1]).toBeGreaterThan(0);
    expect(entered[1]).toBeLessThan(12);
    expect(entered[2]).toBe(0);
  });

  it('shows a family only published results of their own child', async () => {
    const { ctx, summary, people } = world;
    const family = login(summary, 'family', 2); // IQ0003, Std 10
    const { cookie } = await signIn(ctx, family.loginId, family.password);
    const own = people.find((s) => s.admissionNo === family.loginId)!;
    const res = await ctx.http(cookie).get(`/api/students/${own.id}/results`);
    expect(res.status).toBe(200);
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0]).toMatchObject({
      exam: { title: 'Unit Test 1', batchName: 'Std 10 - Morning' },
      rankedOf: 12,
    });
    const classmate = people.find((s) => s.admissionNo === 'IQ0006')!;
    expect((await ctx.http(cookie).get(`/api/students/${classmate.id}/results`)).status).toBe(404);
  });

  // ---------------------------------------------------------------- notices
  it('posts a pinned holiday notice, a Std 10 notice and one that has expired', async () => {
    const { ctx, summary } = world;
    const owner = login(summary, 'owner');
    const { cookie } = await signIn(ctx, owner.loginId, owner.password);
    const res = await ctx.http(cookie).get('/api/notices');
    const items: Notice[] = res.json.items;
    expect(items).toHaveLength(3);

    const [holiday, ...others] = items;
    expect(holiday).toMatchObject({ audience: 'all', pinned: true, expired: false });
    expect(holiday!.title).toMatch(/^Holiday on /);
    expect(holiday!.expiresOn! >= TODAY).toBe(true);
    const std10 = others.find((n) => n.audience === 'batch')!;
    expect(std10).toMatchObject({ batchName: 'Std 10 - Morning', expired: false });
    const old = others.find((n) => n.expired)!;
    expect(old).toMatchObject({ audience: 'all', pinned: false });
    expect(old.expiresOn! < TODAY).toBe(true);
    expect(
      ctx.db
        .select()
        .from(notices)
        .all()
        .every((n) => n.createdAt <= ctx.now().toISOString()),
    ).toBe(true);
  });

  it('shows each family only the notices meant for them', async () => {
    const { ctx, summary } = world;
    const titles = async (nth: number) => {
      const l = login(summary, 'family', nth);
      const { cookie } = await signIn(ctx, l.loginId, l.password);
      return (await ctx.http(cookie).get('/api/notices')).json.items.map((n: Notice) => n.title);
    };
    const std8 = await titles(0); // IQ0001
    const std10 = await titles(2); // IQ0003
    expect(std8).toHaveLength(1);
    expect(std8[0]).toMatch(/^Holiday on /);
    expect(std10).toHaveLength(2);
    expect(std10).toContain('Mid-term revision class');
    expect([...std8, ...std10]).not.toContain('Parent-teacher meeting');
  });

  // ---------------------------------------------------------------- audit
  it('audits everything through the real services and never records a password', () => {
    const rows = world.ctx.db.select().from(auditLog).all();
    const count = (action: string) => rows.filter((r) => r.action === action).length;
    expect(count('student.created')).toBe(36);
    expect(count('payment.recorded')).toBe(world.summary.counts.payments);
    expect(count('payment.voided')).toBe(1);
    expect(count('fee.charge_added')).toBe(1);
    expect(count('exam.created')).toBe(4);
    expect(count('exam.published')).toBe(3);
    expect(count('notice.created')).toBe(3);
    expect(count('user.created')).toBe(2);
    expect(count('institute.updated')).toBe(1);
    expect(count('batch.created')).toBe(3);

    const text = JSON.stringify(rows);
    for (const secret of ['owner-demo-1', 'staff-demo-1', 'family-demo-1']) {
      expect(text).not.toContain(secret);
    }
  });

  it('prints a short summary with the logins', () => {
    const text = summaryLines(world.summary).join('\n');
    expect(text).toContain('36 students');
    expect(text).toContain('9000000001');
    expect(text).toContain('owner-demo-1');
    expect(text).toContain('staff-demo-1');
    expect(text).toContain('IQ0005');
    expect(text).toContain('31 family logins');
  });
});

// ---------------------------------------------------------------- determinism & refusal
/** Everything that is data, with ids, password hashes and database-clock timestamps left out. */
function snapshot(db: Db) {
  const studentNo = new Map(
    db
      .select()
      .from(students)
      .all()
      .map((s) => [s.id, s.admissionNo]),
  );
  const batchName = new Map(
    db
      .select()
      .from(batches)
      .all()
      .map((b) => [b.id, b.name]),
  );
  const stable = <T>(rows: T[]): T[] =>
    rows.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

  const sessionKey = new Map(
    db
      .select()
      .from(attendanceSessions)
      .all()
      .map((s) => [s.id, `${batchName.get(s.batchId)} ${s.date}`]),
  );
  const subjectKey = new Map(
    db
      .select()
      .from(examSubjects)
      .innerJoin(exams, eq(exams.id, examSubjects.examId))
      .all()
      .map((r) => [
        r.exam_subjects.id,
        `${batchName.get(r.exams.batchId)} ${r.exams.title} ${r.exam_subjects.name}`,
      ]),
  );
  return {
    users: stable(
      db
        .select()
        .from(users)
        .all()
        .map(({ loginId, role, name, mustChangePassword, active }) => ({
          loginId,
          role,
          name,
          mustChangePassword,
          active,
        })),
    ),
    students: stable(
      db
        .select()
        .from(students)
        .all()
        .map(({ id, createdAt, updatedAt, ...rest }) => rest),
    ),
    enrollments: stable(
      db
        .select()
        .from(enrollments)
        .all()
        .map((e) => [studentNo.get(e.studentId), batchName.get(e.batchId), e.joinedOn, e.status]),
    ),
    charges: stable(
      db
        .select()
        .from(feeCharges)
        .all()
        .map(
          ({
            id,
            studentId,
            academicYearId,
            createdBy,
            voidedBy,
            createdAt,
            voidedAt,
            ...rest
          }) => ({
            ...rest,
            student: studentNo.get(studentId),
            voided: voidedAt !== null,
          }),
        ),
    ),
    payments: stable(
      db
        .select()
        .from(payments)
        .all()
        .map(({ id, studentId, createdBy, voidedBy, voidedAt, ...rest }) => ({
          ...rest,
          student: studentNo.get(studentId),
          voided: voidedAt !== null,
        })),
    ),
    marks: stable(
      db
        .select()
        .from(attendanceMarks)
        .all()
        .map((m) => [sessionKey.get(m.sessionId), studentNo.get(m.studentId), m.status]),
    ),
    sessions: stable(
      db
        .select()
        .from(attendanceSessions)
        .all()
        .map((s) => [sessionKey.get(s.id), s.slot, s.createdAt]),
    ),
    exams: stable(
      db
        .select()
        .from(exams)
        .all()
        .map((e) => [batchName.get(e.batchId), e.title, e.heldOn, e.status, e.publishedAt]),
    ),
    examMarks: stable(
      db
        .select()
        .from(examMarks)
        .all()
        .map((m) => [
          subjectKey.get(m.examSubjectId),
          studentNo.get(m.studentId),
          m.marks,
          m.absent,
        ]),
    ),
    notices: stable(
      db
        .select()
        .from(notices)
        .all()
        .map(({ id, createdBy, batchId, ...rest }) => ({
          ...rest,
          batch: batchId && batchName.get(batchId),
        })),
    ),
    audit: db.all(sql`SELECT action, entity, summary FROM audit_log ORDER BY rowid`),
  };
}

describe('determinism', () => {
  it('gives identical data on every run, apart from ids and password hashes', async () => {
    const [a, b] = await Promise.all([seeded(), seeded()]);
    const first = snapshot(a.ctx.db);
    expect(first.students).toHaveLength(36);
    expect(first.audit.length).toBeGreaterThan(300);
    expect(snapshot(b.ctx.db)).toEqual(first);
    expect(b.summary).toEqual(a.summary);
  }, 60_000);

  it('gives different people for a different seed, and nothing from Math.random', async () => {
    const ctx = createTestContext();
    await seedDemo(ctx.db, { now: ctx.now(), seed: 7 });
    const other = await seeded();
    expect(snapshot(ctx.db).students.map((s) => s.name)).not.toEqual(
      snapshot(other.ctx.db).students.map((s) => s.name),
    );
    const random = vi.spyOn(Math, 'random');
    const again = await seeded();
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
    expect(snapshot(again.ctx.db)).toEqual(snapshot(other.ctx.db));
  }, 60_000);
});

describe('refusing to overwrite', () => {
  it('refuses a second run and leaves the first one untouched', async () => {
    const { ctx } = await seeded();
    const before = snapshot(ctx.db);
    await expect(seedDemo(ctx.db, { now: ctx.now() })).rejects.toThrow(
      'already has 36 students and 38 users',
    );
    expect(snapshot(ctx.db)).toEqual(before);
  }, 60_000);

  it('refuses a database that has any user, or any student, and writes nothing', async () => {
    const withUser = createTestContext();
    await seedOwner(withUser);
    await expect(seedDemo(withUser.db, { now: withUser.now() })).rejects.toThrow(
      'already has 0 students and 1 users',
    );
    expect(withUser.db.select().from(students).all()).toHaveLength(0);
    expect(withUser.db.select().from(batches).all()).toHaveLength(0);

    const withStudent = createTestContext();
    withStudent.db
      .insert(students)
      .values({ id: 's1', admissionNo: 'IQ0001', name: 'Walk In', joinedOn: TODAY })
      .run();
    await expect(seedDemo(withStudent.db, { now: withStudent.now() })).rejects.toThrow(
      'already has 1 students and 0 users',
    );
    expect(withStudent.db.select().from(users).all()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- other days
describe('on other days of the year', () => {
  // Day one of the year, early days of a month, a month-end, and the first days of the next year.
  it.each([
    '2026-04-01T04:00:00Z',
    '2026-04-04T09:00:00Z',
    '2026-06-20T06:00:00Z',
    '2026-12-03T06:00:00Z',
    '2027-01-02T06:00:00Z',
    '2027-03-31T12:00:00Z',
    '2027-04-03T06:00:00Z',
  ])(
    'seeds a sensible demo at %s',
    async (iso) => {
      const { db, sqlite } = openDatabase(':memory:');
      runMigrations(db, sqlite);
      const now = new Date(iso);
      const summary = await seedDemo(db, { now });
      const today = summary.today;

      expect(summary.counts.students).toBe(36);
      expect(summary.counts).toMatchObject({
        batches: 3,
        publishedExams: 3,
        draftExams: 1,
        notices: 3,
      });

      const rows = db.select().from(payments).orderBy(payments.receiptNo).all();
      expect(rows.map((p) => p.receiptNo)).toEqual(
        rows.map((_, i) => `IQRA-${String(i + 1).padStart(5, '0')}`),
      );
      const people = db.select().from(students).all();
      const joinedOn = new Map(people.map((s) => [s.id, s.joinedOn]));
      for (const p of rows) {
        expect(p.paidOn <= today).toBe(true);
        expect(p.paidOn >= joinedOn.get(p.studentId)!).toBe(true);
        expect(p.createdAt <= now.toISOString()).toBe(true);
      }
      for (const s of people) {
        const statement = getFeeStatement(db, s.id, now);
        expect(statement.summary.outstanding).toBeGreaterThanOrEqual(0);
        expect(s.joinedOn <= today).toBe(true);
      }

      const sessions = db.select().from(attendanceSessions).all();
      expect(sessions.every((s) => s.date <= today && s.date >= addDays(today, -20))).toBe(true);
      for (const m of db.select().from(attendanceMarks).all()) {
        const session = sessions.find((s) => s.id === m.sessionId)!;
        expect(joinedOn.get(m.studentId)! <= session.date).toBe(true);
      }

      for (const exam of db.select().from(exams).all()) {
        expect(exam.heldOn <= today).toBe(true);
        const results: ExamResults = getExamResults(db, exam.id);
        if (exam.status === 'published') {
          expect(results.rows.filter((r) => r.rank !== null)).toHaveLength(12);
        }
        const roster = db
          .select({ joinedOn: students.joinedOn })
          .from(enrollments)
          .innerJoin(students, eq(students.id, enrollments.studentId))
          .where(eq(enrollments.batchId, exam.batchId))
          .all();
        expect(roster.every((s) => s.joinedOn <= exam.heldOn)).toBe(true);
      }
      sqlite.close();
    },
    60_000,
  );
});

// ---------------------------------------------------------------- command line
describe('pnpm seed:demo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'iqra-seed-'));
  const dbPath = join(dir, 'iqra.db');
  const env = { NODE_ENV: 'development', DATABASE_PATH: dbPath };
  const lines = { log: [] as string[], error: [] as string[] };
  const rowsIn = (table: 'students' | 'users') => {
    const sqlite = new Database(dbPath, { readonly: true });
    try {
      return (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    } finally {
      sqlite.close();
    }
  };

  const capture = () => {
    lines.log = [];
    lines.error = [];
    vi.spyOn(console, 'log').mockImplementation((line) => void lines.log.push(String(line)));
    vi.spyOn(console, 'error').mockImplementation((line) => void lines.error.push(String(line)));
  };
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses to run in production and does not even create the database', async () => {
    capture();
    expect(await run([], { ...env, NODE_ENV: 'production' })).toBe(1);
    expect(lines.error.join('\n')).toContain('NODE_ENV=production');
    expect(existsSync(dbPath)).toBe(false);
    expect(await run(['--force'], { ...env, NODE_ENV: 'production' })).toBe(1);
    expect(existsSync(dbPath)).toBe(false);
  });

  it('rejects an option it does not know', async () => {
    capture();
    expect(await run(['--wipe'], env)).toBe(1);
    expect(lines.error.join('\n')).toContain('--wipe');
    expect(existsSync(dbPath)).toBe(false);
  });

  it('loads into an existing but empty database and prints the logins', async () => {
    const { sqlite, db } = openDatabase(dbPath);
    runMigrations(db, sqlite);
    sqlite.close();

    capture();
    expect(await run([], env)).toBe(0);
    expect(lines.error).toEqual([]);
    const out = lines.log.join('\n');
    expect(out).toContain('Demo data loaded');
    expect(out).toContain('owner-demo-1');
    expect(rowsIn('students')).toBe(36);
    expect(rowsIn('users')).toBe(38);
  }, 60_000);

  it('refuses to run twice, naming what is there, without --force', async () => {
    capture();
    expect(await run([], env)).toBe(1);
    expect(lines.error.join('\n')).toContain('already has 36 students and 38 users');
    expect(lines.error.join('\n')).toContain('--force');
    expect(lines.log).toEqual([]);
    expect(rowsIn('students')).toBe(36);
  });

  it('with --force says what it deletes first, then starts over', async () => {
    const { sqlite } = openDatabase(dbPath);
    sqlite
      .prepare("UPDATE students SET name = 'Edited by hand' WHERE admission_no = 'IQ0001'")
      .run();
    sqlite.close();

    capture();
    expect(await run(['--force'], env)).toBe(0);
    expect(lines.error).toEqual([]);
    expect(lines.log[0]).toContain('deleting');
    expect(lines.log[0]).toContain(dbPath);
    expect(lines.log[0]).toContain('36 students and 38 users');
    expect(lines.log.findIndex((l) => l.startsWith('Demo data loaded'))).toBeGreaterThan(0);

    const sqlite2 = new Database(dbPath, { readonly: true });
    expect(
      sqlite2.prepare("SELECT count(*) AS n FROM students WHERE name = 'Edited by hand'").get(),
    ).toEqual({ n: 0 });
    expect(sqlite2.prepare('SELECT value FROM counters WHERE name = ?').get('admission')).toEqual({
      value: 36,
    });
    sqlite2.close();
  }, 60_000);
});

// ---------------------------------------------------------------- the pieces
describe('demo building blocks', () => {
  it('createRng repeats for a seed, differs between seeds and respects its bounds', () => {
    const draw = (seed: number) => {
      const rng = createRng(seed);
      return Array.from({ length: 50 }, () => rng.int(3, 7));
    };
    expect(draw(1)).toEqual(draw(1));
    expect(draw(1)).not.toEqual(draw(2));
    const values = draw(9);
    expect(Math.min(...values)).toBe(3);
    expect(Math.max(...values)).toBe(7);

    const rng = createRng(5);
    const shuffled = rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...shuffled].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (let i = 0; i < 100; i++) {
      const x = rng.next();
      expect(x >= 0 && x < 1).toBe(true);
    }
  });

  it('forceTie makes the 3rd and 4th totals equal and leaves the absent student alone', () => {
    const scores = [
      [40, 40, 40], // 120
      [30, 30, 30], // 90
      [20, 30, 33], // 83
      [10, 20, 30], // 60
      [0, 0, 0], // the absent one
      [5, 5, 5],
    ];
    const before = scores.map((row) => [...row]);
    forceTie(scores, [50, 50, 50], 4);
    const total = (row: number[]) => row.reduce((a, b) => a + b, 0);
    expect(total(scores[3]!)).toBe(total(scores[2]!));
    expect(scores[3]).not.toEqual([10, 20, 30]); // lifted across the subjects, not just one
    for (const i of [0, 1, 2, 4, 5]) expect(scores[i]).toEqual(before[i]);
  });

  it('forceTie copes with little room and with too few students', () => {
    const tight = [
      [50, 50],
      [50, 50],
      [50, 50],
      [49.5, 50],
    ];
    forceTie(tight, [50, 50], -1);
    expect(tight[3]).toEqual([50, 50]);
    const few = [[1], [2]];
    forceTie(few, [10], -1);
    expect(few).toEqual([[1], [2]]);
  });

  describe('planPayments on 13 Dec 2026, fee Rs 1,200, due on the 5th', () => {
    const base = {
      today: '2026-12-13',
      fee: 120000,
      dueDay: 5,
      lastPeriod: '2027-03',
    };
    const plan = (style: Parameters<typeof planPayments>[0], joinedOn: string, seed = 3) =>
      planPayments(style, { ...base, joinedOn }, createRng(seed));

    it('onTime pays once a month by the due day', () => {
      const payments = plan('onTime', '2026-04-01');
      expect(payments.map((p) => p.date.slice(0, 7))).toEqual([
        '2026-04',
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
      ]);
      for (const p of payments) {
        expect(p.amount).toBe(120000);
        expect(Number(p.date.slice(8)) <= 5).toBe(true);
      }
    });

    it('a family that joined mid-month pays on the day they joined, not before', () => {
      const [first] = plan('onTime', '2026-04-20');
      expect(first!.date).toBe('2026-04-20');
    });

    it('never plans a payment after today or before joining', () => {
      for (const style of ['onTime', 'bulk', 'prepaid', 'overdue', 'partial'] as const) {
        for (const joinedOn of ['2026-04-01', '2026-10-30', '2026-12-13']) {
          for (const p of plan(style, joinedOn, 11)) {
            expect(p.date <= base.today).toBe(true);
            expect(p.date >= joinedOn).toBe(true);
            expect(p.amount).toBeGreaterThan(0);
          }
        }
      }
    });

    it('bulk pays two or three months together, labelled with the months', () => {
      const payments = plan('bulk', '2026-04-01');
      const months = payments.map((p) => p.amount / 120000);
      expect(months.every((m) => m === 2 || m === 3)).toBe(true);
      expect(payments[0]!.note).toMatch(/^Apr 2026 to (May|Jun) 2026$/);
    });

    it('prepaid pays the rest of the year at once', () => {
      const [only, ...rest] = plan('prepaid', '2026-05-04');
      expect(rest).toEqual([]);
      expect(only!.amount).toBe(120000 * 11); // May to March
    });

    it('overdue stops paying 2 to 4 months before today', () => {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const paid = plan('overdue', '2026-04-01', seed).map((p) => p.date.slice(0, 7));
        const last = paid.at(-1)!;
        // Dec is due; the unpaid months are the 2-4 ending in Dec, so the last payment is Aug-Oct.
        expect(['2026-08', '2026-09', '2026-10']).toContain(last);
      }
    });

    it('partial pays in full until last month, then part of the latest', () => {
      const payments = plan('partial', '2026-04-01');
      expect(payments).toHaveLength(9);
      const last = payments.at(-1)!;
      expect(last.amount).toBeGreaterThanOrEqual(48000);
      expect(last.amount).toBeLessThanOrEqual(84000);
      expect(last.amount % 5000).toBe(0);
      expect(last.note).toBe('Part payment, balance to follow');
      expect(payments.slice(0, -1).every((p) => p.amount === 120000)).toBe(true);
    });
  });
});
