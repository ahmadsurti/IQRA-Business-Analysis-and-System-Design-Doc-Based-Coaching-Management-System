import type { AttendanceStatus } from '@iqra/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  academicYears,
  attendanceMarks,
  attendanceSessions,
  auditLog,
  batches,
  enrollments,
  students,
} from '../src/db/schema';
import { newId } from '../src/lib/ids';
import { attendanceLock, attendancePercent } from '../src/modules/attendance/service';
import { createTestContext, type TestContext } from './helpers';
import { type SeededStudent, seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

/*
 * Default test clock: Monday 14 Dec 2026, 12:00 IST (06:30Z). Academic year 2026-27.
 */
const TODAY = '2026-12-14';
const YESTERDAY = '2026-12-13';
const TOMORROW = '2026-12-15';

async function world() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx);
  // Seeded out of alphabetical order to prove the roster is sorted by name.
  const zara = await seedStudent(ctx, batch.id, { name: 'Zara Khan' });
  const adil = await seedStudent(ctx, batch.id, { name: 'Adil Shaikh' });
  const meena = await seedStudent(ctx, batch.id, { name: 'Meena Rao' });
  return { ctx, owner, staff, batch, zara, adil, meena, asOwner: ctx.http(owner.cookie) };
}
type World = Awaited<ReturnType<typeof world>>;

const mark = (s: SeededStudent, status: AttendanceStatus) => ({ studentId: s.id, status });

const body = (w: World, over: Record<string, unknown> = {}) => ({
  batchId: w.batch.id,
  date: TODAY,
  slot: 1,
  marks: [mark(w.adil, 'P'), mark(w.meena, 'A'), mark(w.zara, 'L')],
  ...over,
});

const save = (w: World, over: Record<string, unknown> = {}, as = w.staff.cookie) =>
  w.ctx.http(as).put('/api/attendance/session', body(w, over));

const rosterUrl = (w: World, query = '') => `/api/attendance/roster?batchId=${w.batch.id}${query}`;

const sessionRows = (ctx: TestContext) => ctx.db.select().from(attendanceSessions).all();
const markRows = (ctx: TestContext) => ctx.db.select().from(attendanceMarks).all();
const auditRows = (ctx: TestContext, action: string) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, action)).all();
const nothingWritten = (ctx: TestContext) => ({
  sessions: sessionRows(ctx).length,
  marks: markRows(ctx).length,
  audit: ctx.db.select().from(auditLog).all().length,
});

/** Inserts a session straight into the database, as if taken on `date`. */
function recordSession(
  ctx: TestContext,
  batchId: string,
  date: string,
  marksByStudent: Record<string, AttendanceStatus>,
  slot = 1,
  title: string | null = null,
) {
  const id = newId();
  ctx.db.insert(attendanceSessions).values({ id, batchId, date, slot, title }).run();
  const rows = Object.entries(marksByStudent).map(([studentId, status]) => ({
    sessionId: id,
    studentId,
    status,
  }));
  if (rows.length > 0) ctx.db.insert(attendanceMarks).values(rows).run();
  return id;
}

afterEach(() => vi.restoreAllMocks());

// ------------------------------------------------------------------------------------------
describe('pure rules', () => {
  it('percent counts present and late over present, late and absent; excused is ignored', () => {
    expect(attendancePercent({ P: 0, A: 0, L: 0, E: 0 })).toBeNull();
    expect(attendancePercent({ P: 0, A: 0, L: 0, E: 5 })).toBeNull();
    expect(attendancePercent({ P: 0, A: 3, L: 0, E: 0 })).toBe(0);
    expect(attendancePercent({ P: 4, A: 0, L: 0, E: 0 })).toBe(100);
    expect(attendancePercent({ P: 1, A: 1, L: 1, E: 1 })).toBe(66.7); // 2/3
    expect(attendancePercent({ P: 7, A: 1, L: 0, E: 9 })).toBe(87.5);
    expect(attendancePercent({ P: 0, A: 1, L: 1, E: 0 })).toBe(50);
    expect(attendancePercent({ P: 1, A: 15, L: 0, E: 0 })).toBe(6.3); // 6.25 rounds half up
  });

  it('only the owner may edit a past day; nobody may edit the future', () => {
    expect(attendanceLock(TODAY, TODAY, false)).toBeNull();
    expect(attendanceLock(TODAY, TODAY, true)).toBeNull();
    expect(attendanceLock(YESTERDAY, TODAY, false)).toBe('past');
    expect(attendanceLock(YESTERDAY, TODAY, true)).toBeNull();
    expect(attendanceLock('2020-01-01', TODAY, false)).toBe('past');
    expect(attendanceLock(TOMORROW, TODAY, false)).toBe('future');
    expect(attendanceLock(TOMORROW, TODAY, true)).toBe('future');
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /attendance/roster', () => {
  it('lists the batch ordered by name, unmarked, with the primary contact', async () => {
    const w = await world();
    const res = await w.asOwner.get(rosterUrl(w));
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      batch: { id: w.batch.id, name: w.batch.name },
      date: TODAY,
      slot: 1,
      session: null,
      editable: true,
      lockedReason: null,
      students: [w.adil, w.meena, w.zara].map((s) => ({
        studentId: s.id,
        admissionNo: s.admissionNo,
        name: s.name,
        status: null,
        contactName: 'Father',
        contactPhone: '9876543210',
      })),
    });
  });

  it('uses the primary contact parent, falling back through the other numbers', async () => {
    const w = await world();
    w.ctx.db
      .update(students)
      .set({ primaryContact: 'mother', motherName: 'Mina', motherPhone: '9123456780' })
      .where(eq(students.id, w.adil.id))
      .run();
    const res = await w.asOwner.get(rosterUrl(w));
    const adil = res.json.students.find((s: any) => s.studentId === w.adil.id);
    expect(adil).toMatchObject({ contactName: 'Mina', contactPhone: '9123456780' });
  });

  it('defaults date to today and slot to 1, also when the filters are blank', async () => {
    const w = await world();
    for (const query of ['', '&date=&slot=']) {
      const res = await w.asOwner.get(rosterUrl(w, query));
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ date: TODAY, slot: 1 });
    }
  });

  it('leaves out inactive students, left students and other batches', async () => {
    const w = await world();
    const other = seedBatch(w.ctx, 'Std 9');
    await seedStudent(w.ctx, other.id, { name: 'Other Batch Kid' });
    w.ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, w.zara.id)).run();
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, w.meena.id))
      .run();
    const res = await w.asOwner.get(rosterUrl(w));
    expect(res.json.students.map((s: any) => s.name)).toEqual(['Adil Shaikh']);
  });

  it('merges the existing marks and session details; unmarked students stay null', async () => {
    const w = await world();
    const saved = await save(w, { title: 'Maths', marks: [mark(w.adil, 'P'), mark(w.zara, 'A')] });
    expect(saved.status).toBe(200);
    const res = await w.asOwner.get(rosterUrl(w));
    expect(res.json.session).toEqual({
      id: expect.any(String),
      title: 'Maths',
      takenByName: 'Sam Staff',
      updatedAt: '2026-12-14T06:30:00.000Z',
    });
    expect(res.json.students.map((s: any) => [s.name, s.status])).toEqual([
      ['Adil Shaikh', 'P'],
      ['Meena Rao', null],
      ['Zara Khan', 'A'],
    ]);
  });

  it('shows marks only for the requested date and slot', async () => {
    const w = await world();
    await save(w);
    for (const query of ['&slot=2', `&date=${YESTERDAY}`]) {
      const res = await w.asOwner.get(rosterUrl(w, query));
      expect(res.json.session).toBeNull();
      expect(res.json.students.every((s: any) => s.status === null)).toBe(true);
    }
  });

  it.each([
    ['owner', TODAY, true, null],
    ['owner', YESTERDAY, true, null],
    ['owner', TOMORROW, false, 'Cannot mark a future date'],
    ['staff', TODAY, true, null],
    ['staff', YESTERDAY, false, 'Only the owner can change past attendance'],
    ['staff', TOMORROW, false, 'Cannot mark a future date'],
  ] as const)('%s viewing %s: editable=%s', async (role, date, editable, reason) => {
    const w = await world();
    const res = await w.ctx.http(w[role].cookie).get(rosterUrl(w, `&date=${date}`));
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ editable, lockedReason: reason });
  });

  it('works out "today" in IST, not UTC', async () => {
    const w = await world();
    w.ctx.setNow('2026-12-14T19:00:00Z'); // 00:30 on 15 Dec in India
    const res = await w.ctx.http(w.staff.cookie).get(rosterUrl(w));
    expect(res.json).toMatchObject({ date: TOMORROW, editable: true });
    const old = await w.ctx.http(w.staff.cookie).get(rosterUrl(w, `&date=${TODAY}`));
    expect(old.json.editable).toBe(false);
  });

  it('answers 404 for an unknown batch and 422 for bad queries', async () => {
    const w = await world();
    expect((await w.asOwner.get('/api/attendance/roster?batchId=nope')).status).toBe(404);
    const bad = [
      '',
      '?batchId=',
      `?batchId=${w.batch.id}&slot=0`,
      `?batchId=${w.batch.id}&slot=7`,
      `?batchId=${w.batch.id}&slot=1.5`,
      `?batchId=${w.batch.id}&slot=abc`,
      `?batchId=${w.batch.id}&date=2026-02-30`,
      `?batchId=${w.batch.id}&date=tomorrow`,
    ];
    for (const query of bad) {
      const res = await w.asOwner.get(`/api/attendance/roster${query}`);
      expect(res.status, query).toBe(422);
      expect(res.json.error.code).toBe('VALIDATION');
    }
  });

  it('is for owner and staff only', async () => {
    const w = await world();
    expect((await w.ctx.http().get(rosterUrl(w))).status).toBe(401);
    expect((await w.ctx.http(w.zara.family.cookie).get(rosterUrl(w))).status).toBe(403);
    expect((await w.ctx.http(w.staff.cookie).get(rosterUrl(w))).status).toBe(200);
  });
});

// ------------------------------------------------------------------------------------------
describe('PUT /attendance/session', () => {
  it('creates the session and its marks, then returns the fresh roster', async () => {
    const w = await world();
    const res = await save(w, { title: 'Maths' });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      date: TODAY,
      slot: 1,
      editable: true,
      session: { title: 'Maths', takenByName: 'Sam Staff' },
    });
    expect(res.json.students.map((s: any) => s.status)).toEqual(['P', 'A', 'L']);
    const [session] = sessionRows(w.ctx);
    expect(session).toMatchObject({
      batchId: w.batch.id,
      date: TODAY,
      slot: 1,
      title: 'Maths',
      takenBy: w.staff.id,
      createdAt: '2026-12-14T06:30:00.000Z',
    });
    expect(markRows(w.ctx)).toHaveLength(3);
  });

  it('defaults the slot to 1 and the title to none', async () => {
    const w = await world();
    const { slot: _slot, ...withoutSlot } = body(w);
    const res = await w.ctx.http(w.staff.cookie).put('/api/attendance/session', withoutSlot);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ slot: 1, session: { title: null } });
  });

  it('saving again updates the same session and replaces its marks', async () => {
    const w = await world();
    await save(w, { title: 'Maths' });
    const [first] = sessionRows(w.ctx);
    w.ctx.setNow('2026-12-14T09:00:00Z');

    const res = await save(
      w,
      { title: 'Science', marks: [mark(w.adil, 'A'), mark(w.meena, 'P')] },
      w.owner.cookie,
    );
    expect(res.status).toBe(200);

    const sessions = sessionRows(w.ctx);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      id: first!.id,
      title: 'Science',
      takenBy: w.owner.id,
      createdAt: '2026-12-14T06:30:00.000Z',
      updatedAt: '2026-12-14T09:00:00.000Z',
    });
    // Zara was left out of the payload, so her mark is gone rather than kept.
    expect(markRows(w.ctx)).toHaveLength(2);
    expect(res.json.session.takenByName).toBe('Olivia Owner');
    expect(res.json.students.map((s: any) => [s.name, s.status])).toEqual([
      ['Adil Shaikh', 'A'],
      ['Meena Rao', 'P'],
      ['Zara Khan', null],
    ]);
  });

  it('a second slot on the same day is a separate session', async () => {
    const w = await world();
    await save(w, { slot: 1, title: 'Maths' });
    const second = await save(w, {
      slot: 2,
      title: 'Science',
      marks: [mark(w.adil, 'A'), mark(w.meena, 'A'), mark(w.zara, 'A')],
    });
    expect(second.status).toBe(200);
    expect(sessionRows(w.ctx)).toHaveLength(2);
    expect(markRows(w.ctx)).toHaveLength(6);
    const first = await w.asOwner.get(rosterUrl(w, '&slot=1'));
    expect(first.json.students.map((s: any) => s.status)).toEqual(['P', 'A', 'L']);
    expect(first.json.session.title).toBe('Maths');
  });

  it('rejects a future date for everyone and writes nothing', async () => {
    const w = await world();
    for (const who of [w.staff, w.owner]) {
      const res = await save(w, { date: TOMORROW }, who.cookie);
      expect(res.status).toBe(400);
      expect(res.json.error.code).toBe('FUTURE_DATE');
    }
    expect(nothingWritten(w.ctx)).toEqual({ sessions: 0, marks: 0, audit: 0 });
  });

  it('blocks staff from a past day with ATTENDANCE_LOCKED and leaves the data alone', async () => {
    const w = await world();
    await save(w, { date: YESTERDAY }, w.owner.cookie);
    const before = nothingWritten(w.ctx);

    const res = await save(
      w,
      { date: YESTERDAY, marks: [mark(w.adil, 'A'), mark(w.meena, 'A'), mark(w.zara, 'A')] },
      w.staff.cookie,
    );
    expect(res.status).toBe(403);
    expect(res.json.error).toMatchObject({
      code: 'ATTENDANCE_LOCKED',
      message: 'Only the owner can change past attendance',
    });
    expect(nothingWritten(w.ctx)).toEqual(before);
    expect(
      markRows(w.ctx)
        .map((m) => m.status)
        .sort(),
    ).toEqual(['A', 'L', 'P']);
  });

  it('lets the owner change a past day and audits it as an override', async () => {
    const w = await world();
    await save(w, { date: YESTERDAY }, w.owner.cookie);
    const res = await save(
      w,
      { date: YESTERDAY, marks: [mark(w.adil, 'P'), mark(w.meena, 'P'), mark(w.zara, 'L')] },
      w.owner.cookie,
    );
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ date: YESTERDAY, editable: true });
    expect(res.json.students.map((s: any) => s.status)).toEqual(['P', 'P', 'L']);

    // Back-filling a day nobody took is a past-date save too, so it is audited the same way.
    const rows = auditRows(w.ctx, 'attendance.overridden');
    expect(rows).toHaveLength(2);
    expect(auditRows(w.ctx, 'attendance.saved')).toHaveLength(0);
    const latest = rows.at(-1)!;
    expect(latest).toMatchObject({
      actorId: w.owner.id,
      entity: 'attendance_session',
      entityId: sessionRows(w.ctx)[0]!.id,
    });
    expect(latest.summary).toContain(w.batch.name);
    expect(latest.summary).toContain('13 Dec 2026');
    expect(JSON.parse(latest.details!)).toEqual({
      batchId: w.batch.id,
      batchName: w.batch.name,
      date: YESTERDAY,
      slot: 1,
      counts: { P: 2, A: 0, L: 1, E: 0 },
      changed: 1, // only Meena moved, A to P
    });
  });

  it('audits a same-day save as attendance.saved with the P/A/L/E counts', async () => {
    const w = await world();
    await save(w, { marks: [mark(w.adil, 'P'), mark(w.meena, 'A'), mark(w.zara, 'E')] });
    const rows = auditRows(w.ctx, 'attendance.saved');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: w.staff.id, actorName: 'Sam Staff' });
    expect(JSON.parse(rows[0]!.details!)).toMatchObject({
      date: TODAY,
      counts: { P: 1, A: 1, L: 0, E: 1 },
      changed: 3,
    });
    expect(auditRows(w.ctx, 'attendance.overridden')).toHaveLength(0);
  });

  it('works out the editable day in IST', async () => {
    const w = await world();
    w.ctx.setNow('2026-12-14T19:00:00Z'); // 15 Dec in India
    expect((await save(w, { date: TOMORROW })).status).toBe(200);
    const stale = await save(w, { date: TODAY });
    expect(stale.status).toBe(403);
    expect(stale.json.error.code).toBe('ATTENDANCE_LOCKED');
  });

  it('only accepts students who are active in the batch, naming the ones it refuses', async () => {
    const w = await world();
    const other = seedBatch(w.ctx, 'Std 9');
    const stranger = await seedStudent(w.ctx, other.id, { name: 'Stranger' });
    const gone = await seedStudent(w.ctx, w.batch.id, { name: 'Gone Away' });
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, gone.id))
      .run();
    const inactive = await seedStudent(w.ctx, w.batch.id, { name: 'Inactive Kid' });
    w.ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, inactive.id)).run();

    const res = await save(w, {
      marks: [mark(w.adil, 'P'), mark(stranger, 'P'), mark(gone, 'A'), mark(inactive, 'P')],
    });
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('VALIDATION');
    for (const s of [stranger, gone, inactive]) expect(res.json.error.message).toContain(s.id);
    expect(res.json.error.message).not.toContain(w.adil.id);
    expect(res.json.error.fields.marks).toBe(res.json.error.message);

    const unknown = await save(w, { marks: [{ studentId: 'no-such-student', status: 'P' }] });
    expect(unknown.status).toBe(422);
    expect(unknown.json.error.message).toContain('no-such-student');
    expect(nothingWritten(w.ctx)).toEqual({ sessions: 0, marks: 0, audit: 0 });
  });

  it('rejects the same student twice', async () => {
    const w = await world();
    const res = await save(w, { marks: [mark(w.adil, 'P'), mark(w.adil, 'A')] });
    expect(res.status).toBe(422);
    expect(res.json.error.message).toContain(w.adil.id);
    expect(nothingWritten(w.ctx)).toEqual({ sessions: 0, marks: 0, audit: 0 });
  });

  it('validates the body', async () => {
    const w = await world();
    const cases: Record<string, unknown>[] = [
      { marks: [] },
      { marks: [{ studentId: w.adil.id, status: 'X' }] },
      { marks: [{ studentId: '', status: 'P' }] },
      { slot: 0 },
      { slot: 7 },
      { date: '14-12-2026' },
      { date: '2026-02-30' },
      { batchId: '' },
      { title: 'x'.repeat(41) },
    ];
    for (const over of cases) {
      const res = await save(w, over);
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(res.json.error.code).toBe('VALIDATION');
    }
    expect((await save(w, { batchId: 'nope' })).status).toBe(404);
    expect(nothingWritten(w.ctx)).toEqual({ sessions: 0, marks: 0, audit: 0 });
  });

  it('keeps the old mark of a student who has since left the batch', async () => {
    const w = await world();
    await save(w, { date: YESTERDAY }, w.owner.cookie); // Adil P, Meena A, Zara L
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, w.zara.id))
      .run();

    const res = await save(
      w,
      { date: YESTERDAY, marks: [mark(w.adil, 'A'), mark(w.meena, 'A')] },
      w.owner.cookie,
    );
    expect(res.status).toBe(200);
    expect(res.json.students.map((s: any) => s.name)).toEqual(['Adil Shaikh', 'Meena Rao']);
    const kept = markRows(w.ctx).find((m) => m.studentId === w.zara.id);
    expect(kept?.status).toBe('L');
    const history = await w.asOwner.get(`/api/students/${w.zara.id}/attendance?month=2026-12`);
    expect(history.json.days).toHaveLength(1);
  });

  it('is atomic: a rejected save changes nothing, even on an existing session', async () => {
    const w = await world();
    await save(w, { title: 'Maths' });
    const before = {
      sessions: sessionRows(w.ctx),
      marks: markRows(w.ctx),
      audit: nothingWritten(w.ctx).audit,
    };
    const stranger = await seedStudent(w.ctx, seedBatch(w.ctx, 'Std 9').id);
    const pushesBefore = w.ctx.pushes.length; // the first save marked Meena absent

    w.ctx.setNow('2026-12-14T09:00:00Z');
    const res = await save(w, {
      title: 'Changed',
      marks: [mark(w.adil, 'A'), mark(w.meena, 'A'), mark(stranger, 'A')],
    });
    expect(res.status).toBe(422);
    expect(sessionRows(w.ctx)).toEqual(before.sessions);
    expect(markRows(w.ctx)).toEqual(before.marks);
    expect(nothingWritten(w.ctx).audit).toBe(before.audit);
    expect(w.ctx.pushes).toHaveLength(pushesBefore);
  });

  it('is atomic: a failure after the writes rolls the session and marks back', async () => {
    const w = await world();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Make the audit insert (the last write of the transaction) fail.
    w.ctx.sqlite.exec(
      `CREATE TRIGGER audit_down BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'down'); END`,
    );

    const created = await save(w);
    expect(created.status).toBe(500);
    expect(nothingWritten(w.ctx)).toEqual({ sessions: 0, marks: 0, audit: 0 });
    expect(w.ctx.pushes).toHaveLength(0);

    w.ctx.sqlite.exec('DROP TRIGGER audit_down');
    await save(w, { title: 'Maths' });
    const before = { sessions: sessionRows(w.ctx), marks: markRows(w.ctx) };
    w.ctx.sqlite.exec(
      `CREATE TRIGGER audit_down BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT, 'down'); END`,
    );
    const updated = await save(w, { title: 'Science', marks: [mark(w.adil, 'A')] });
    expect(updated.status).toBe(500);
    expect(sessionRows(w.ctx)).toEqual(before.sessions);
    expect(markRows(w.ctx)).toEqual(before.marks);
  });

  it('is for owner and staff only', async () => {
    const w = await world();
    const anon = await w.ctx.http().put('/api/attendance/session', body(w));
    expect(anon.status).toBe(401);
    const family = await save(w, {}, w.zara.family.cookie);
    expect(family.status).toBe(403);
    expect(nothingWritten(w.ctx)).toEqual({ sessions: 0, marks: 0, audit: 0 });
    expect((await save(w, {}, w.staff.cookie)).status).toBe(200);
    expect((await save(w, {}, w.owner.cookie)).status).toBe(200);
  });
});

// ------------------------------------------------------------------------------------------
describe('absence push', () => {
  const pushed = (w: World) => w.ctx.pushes.flatMap((p) => p.targets);

  it('notifies the family of each student newly marked absent today', async () => {
    const w = await world();
    await save(w, { marks: [mark(w.adil, 'A'), mark(w.meena, 'P'), mark(w.zara, 'A')] });
    expect(w.ctx.pushes).toHaveLength(2);
    expect(w.ctx.pushes.every((p) => p.kind === 'studentFamilies')).toBe(true);
    expect(pushed(w).sort()).toEqual([w.adil.id, w.zara.id].sort());
    const adil = w.ctx.pushes.find((p) => p.targets[0] === w.adil.id)!;
    expect(adil.message).toEqual({
      title: 'Absent today',
      body: 'Adil Shaikh was marked absent today.',
      url: '/attendance',
    });
  });

  it('never re-notifies when an edit leaves a student absent', async () => {
    const w = await world();
    await save(w, { marks: [mark(w.adil, 'A'), mark(w.meena, 'P'), mark(w.zara, 'P')] });
    expect(pushed(w)).toEqual([w.adil.id]);

    // Adil stays absent, Meena is newly absent, Zara stays present.
    await save(w, { marks: [mark(w.adil, 'A'), mark(w.meena, 'A'), mark(w.zara, 'P')] });
    expect(pushed(w)).toEqual([w.adil.id, w.meena.id]);

    // Saving the very same marks again tells nobody anything.
    await save(w, { marks: [mark(w.adil, 'A'), mark(w.meena, 'A'), mark(w.zara, 'P')] });
    expect(w.ctx.pushes).toHaveLength(2);
  });

  it('notifies again if a student goes absent, present, absent', async () => {
    const w = await world();
    const only = (status: AttendanceStatus) => ({ marks: [mark(w.adil, status)] });
    await save(w, only('A'));
    await save(w, only('P'));
    expect(w.ctx.pushes).toHaveLength(1);
    await save(w, only('A'));
    expect(pushed(w)).toEqual([w.adil.id, w.adil.id]);
  });

  it('counts "newly absent" per session, so a second slot notifies again', async () => {
    const w = await world();
    await save(w, { slot: 1, marks: [mark(w.adil, 'A')] });
    await save(w, { slot: 2, marks: [mark(w.adil, 'A')] });
    expect(pushed(w)).toEqual([w.adil.id, w.adil.id]);
  });

  it('does not notify for other statuses', async () => {
    const w = await world();
    await save(w, { marks: [mark(w.adil, 'P'), mark(w.meena, 'L'), mark(w.zara, 'E')] });
    expect(w.ctx.pushes).toHaveLength(0);
  });

  it('does not notify when the owner marks a past day', async () => {
    const w = await world();
    const res = await save(
      w,
      { date: YESTERDAY, marks: [mark(w.adil, 'A'), mark(w.meena, 'A')] },
      w.owner.cookie,
    );
    expect(res.status).toBe(200);
    expect(w.ctx.pushes).toHaveLength(0);
  });

  it('does not notify when the save is refused', async () => {
    const w = await world();
    const absent = { marks: [mark(w.adil, 'A')] };
    await save(w, { ...absent, date: TOMORROW });
    await save(w, { ...absent, date: YESTERDAY });
    await save(w, { marks: [mark(w.adil, 'A'), mark(w.adil, 'A')] });
    await save(w, absent, w.zara.family.cookie);
    expect(w.ctx.pushes).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /attendance/overview', () => {
  async function overviewWorld() {
    const w = await world();
    const beta = seedBatch(w.ctx, 'Std 9');
    const kid = await seedStudent(w.ctx, beta.id, { name: 'Beta Kid' });
    const idle = await seedStudent(w.ctx, beta.id, { name: 'Idle Kid' });
    w.ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, idle.id)).run();
    return { ...w, beta, kid };
  }
  const row = (json: any, name: string) => json.batches.find((b: any) => b.name === name);

  it('sums every session of the day for each active batch', async () => {
    const w = await overviewWorld();
    const { adil, meena, zara } = w;
    recordSession(w.ctx, w.batch.id, TODAY, { [adil.id]: 'P', [meena.id]: 'A', [zara.id]: 'L' }, 1);
    recordSession(w.ctx, w.batch.id, TODAY, { [adil.id]: 'P', [meena.id]: 'E', [zara.id]: 'P' }, 2);
    recordSession(w.ctx, w.batch.id, YESTERDAY, { [adil.id]: 'A', [meena.id]: 'A' }, 1);

    const res = await w.asOwner.get('/api/attendance/overview');
    expect(res.status).toBe(200);
    expect(res.json.date).toBe(TODAY);
    expect(res.json.batches.map((b: any) => b.name)).toEqual(['Std 10 Evening', 'Std 9']);
    expect(row(res.json, 'Std 10 Evening')).toEqual({
      batchId: w.batch.id,
      name: 'Std 10 Evening',
      studentCount: 3,
      marked: true,
      present: 3,
      absent: 1,
      late: 1,
      excused: 1,
    });
    // Nothing recorded yet: studentCount skips the inactive student, marked is false.
    expect(row(res.json, 'Std 9')).toEqual({
      batchId: w.beta.id,
      name: 'Std 9',
      studentCount: 1,
      marked: false,
      present: 0,
      absent: 0,
      late: 0,
      excused: 0,
    });
  });

  it('reports another date, and a date with nothing on it', async () => {
    const w = await overviewWorld();
    recordSession(w.ctx, w.batch.id, YESTERDAY, { [w.adil.id]: 'A', [w.meena.id]: 'A' });
    const past = await w.asOwner.get(`/api/attendance/overview?date=${YESTERDAY}`);
    expect(past.json.date).toBe(YESTERDAY);
    expect(row(past.json, 'Std 10 Evening')).toMatchObject({ marked: true, absent: 2, present: 0 });
    for (const query of [`?date=${TOMORROW}`, '?date=']) {
      const res = await w.asOwner.get(`/api/attendance/overview${query}`);
      expect(res.json.batches.every((b: any) => !b.marked && b.absent === 0)).toBe(true);
    }
  });

  it('counts a session as marked even when it holds no marks', async () => {
    const w = await overviewWorld();
    recordSession(w.ctx, w.beta.id, TODAY, {});
    const res = await w.asOwner.get('/api/attendance/overview');
    expect(row(res.json, 'Std 9')).toMatchObject({ marked: true, present: 0, absent: 0 });
    expect(row(res.json, 'Std 10 Evening').marked).toBe(false);
  });

  it('lists only active batches of the current academic year', async () => {
    const w = await overviewWorld();
    w.ctx.db.update(batches).set({ active: false }).where(eq(batches.id, w.beta.id)).run();
    const lastYear = newId();
    w.ctx.db
      .insert(academicYears)
      .values({ id: lastYear, label: '2025-26', startsOn: '2025-04-01', endsOn: '2026-03-31' })
      .run();
    w.ctx.db
      .insert(batches)
      .values({ id: newId(), academicYearId: lastYear, name: 'Std 8 (last year)' })
      .run();
    const res = await w.asOwner.get('/api/attendance/overview');
    expect(res.json.batches.map((b: any) => b.name)).toEqual(['Std 10 Evening']);
  });

  it('is for owner and staff only', async () => {
    const w = await overviewWorld();
    expect((await w.ctx.http().get('/api/attendance/overview')).status).toBe(401);
    expect((await w.ctx.http(w.zara.family.cookie).get('/api/attendance/overview')).status).toBe(
      403,
    );
    expect((await w.ctx.http(w.staff.cookie).get('/api/attendance/overview')).status).toBe(200);
    expect((await w.asOwner.get('/api/attendance/overview?date=31-12-2026')).status).toBe(422);
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /students/:id/attendance', () => {
  const url = (s: SeededStudent, query = '') => `/api/students/${s.id}/attendance${query}`;

  it('lists the month in date then slot order with totals and percent', async () => {
    const w = await world();
    const other = seedBatch(w.ctx, 'Std 9');
    recordSession(w.ctx, w.batch.id, '2026-12-03', { [w.adil.id]: 'L' }, 1);
    recordSession(w.ctx, w.batch.id, '2026-12-01', { [w.adil.id]: 'P' }, 2, 'Science');
    recordSession(w.ctx, w.batch.id, '2026-12-01', { [w.adil.id]: 'A' }, 1, 'Maths');
    recordSession(w.ctx, other.id, '2026-12-02', { [w.adil.id]: 'E' }, 1);
    // Someone else's marks and other months must not leak in.
    recordSession(w.ctx, w.batch.id, '2026-12-01', { [w.meena.id]: 'A' }, 3);
    recordSession(w.ctx, w.batch.id, '2026-11-30', { [w.adil.id]: 'A' });
    recordSession(w.ctx, w.batch.id, '2027-01-01', { [w.adil.id]: 'A' });

    const res = await w.asOwner.get(url(w.adil, '?month=2026-12'));
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      month: '2026-12',
      days: [
        { date: '2026-12-01', status: 'A', batchName: 'Std 10 Evening', title: 'Maths' },
        { date: '2026-12-01', status: 'P', batchName: 'Std 10 Evening', title: 'Science' },
        { date: '2026-12-02', status: 'E', batchName: 'Std 9', title: null },
        { date: '2026-12-03', status: 'L', batchName: 'Std 10 Evening', title: null },
      ],
      // Excused is not counted: (P + L) / (P + A + L) = 2 / 3.
      totals: { P: 1, A: 1, L: 1, E: 1, total: 3, percent: 66.7 },
    });
  });

  it('covers a whole month including its first and last day', async () => {
    const w = await world();
    for (const date of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) {
      recordSession(w.ctx, w.batch.id, date, { [w.adil.id]: 'P' });
    }
    const dec = await w.asOwner.get(url(w.adil, '?month=2026-12'));
    expect(dec.json.days.map((d: any) => d.date)).toEqual(['2026-12-01', '2026-12-31']);
    const nov = await w.asOwner.get(url(w.adil, '?month=2026-11'));
    expect(nov.json.days.map((d: any) => d.date)).toEqual(['2026-11-30']);
  });

  it('defaults to the current month in IST', async () => {
    const w = await world();
    recordSession(w.ctx, w.batch.id, '2026-12-10', { [w.adil.id]: 'P' });
    recordSession(w.ctx, w.batch.id, '2026-11-10', { [w.adil.id]: 'A' });
    for (const query of ['', '?month=']) {
      const res = await w.asOwner.get(url(w.adil, query));
      expect(res.json.month).toBe('2026-12');
      expect(res.json.days).toHaveLength(1);
    }
    w.ctx.setNow('2026-12-31T20:00:00Z'); // already January in India
    expect((await w.asOwner.get(url(w.adil))).json.month).toBe('2027-01');
  });

  it('an empty month has no days and a null percent', async () => {
    const w = await world();
    const res = await w.asOwner.get(url(w.adil, '?month=2026-05'));
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      month: '2026-05',
      days: [],
      totals: { P: 0, A: 0, L: 0, E: 0, total: 0, percent: null },
    });
  });

  it('a month of only excused days still has a null percent', async () => {
    const w = await world();
    recordSession(w.ctx, w.batch.id, '2026-12-02', { [w.adil.id]: 'E' });
    recordSession(w.ctx, w.batch.id, '2026-12-03', { [w.adil.id]: 'E' });
    const res = await w.asOwner.get(url(w.adil, '?month=2026-12'));
    expect(res.json.totals).toEqual({ P: 0, A: 0, L: 0, E: 2, total: 0, percent: null });
    expect(res.json.days).toHaveLength(2);
  });

  it('rejects a malformed month', async () => {
    const w = await world();
    for (const month of ['2026-13', '2026-00', '2026-1', 'december', '2026-12-01']) {
      const res = await w.asOwner.get(url(w.adil, `?month=${month}`));
      expect(res.status, month).toBe(422);
      expect(res.json.error.code).toBe('VALIDATION');
    }
  });

  it('shows a family only their own child; everyone else is a 404', async () => {
    const w = await world();
    recordSession(w.ctx, w.batch.id, TODAY, { [w.adil.id]: 'A', [w.meena.id]: 'P' });

    const own = await w.ctx.http(w.adil.family.cookie).get(url(w.adil));
    expect(own.status).toBe(200);
    expect(own.json.days).toEqual([
      { date: TODAY, status: 'A', batchName: 'Std 10 Evening', title: null },
    ]);

    const sibling = await w.ctx.http(w.adil.family.cookie).get(url(w.meena));
    expect(sibling.status).toBe(404);
    expect(sibling.json.error.code).toBe('NOT_FOUND');
    // Indistinguishable from a student that does not exist.
    const missing = await w.ctx.http(w.adil.family.cookie).get('/api/students/nope/attendance');
    expect(missing.status).toBe(404);
    expect(missing.json).toEqual(sibling.json);
  });

  it('is open to owner and staff, closed to the signed-out', async () => {
    const w = await world();
    expect((await w.asOwner.get(url(w.adil))).status).toBe(200);
    expect((await w.ctx.http(w.staff.cookie).get(url(w.adil))).status).toBe(200);
    expect((await w.ctx.http().get(url(w.adil))).status).toBe(401);
    expect((await w.asOwner.get('/api/students/nope/attendance')).status).toBe(404);
  });

  it('reflects a save made through the API', async () => {
    const w = await world();
    await save(w, { marks: [mark(w.adil, 'P'), mark(w.meena, 'A'), mark(w.zara, 'L')] });
    await save(w, { slot: 2, title: 'Evening', marks: [mark(w.adil, 'A')] });
    const res = await w.asOwner.get(url(w.adil));
    expect(res.json.days.map((d: any) => [d.status, d.title])).toEqual([
      ['P', null],
      ['A', 'Evening'],
    ]);
    expect(res.json.totals).toMatchObject({ P: 1, A: 1, total: 2, percent: 50 });
  });
});
