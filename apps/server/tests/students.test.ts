import type { StudentCreated, StudentDetail, StudentListItem } from '@iqra/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  auditLog,
  counters,
  enrollments,
  feeCharges,
  feePlans,
  sessions,
  studentAccess,
  students,
  users,
} from '../src/db/schema';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

/*
 * Test clock: Monday 14 Dec 2026, 12:00 IST. Academic year 2026-27 (Apr 2026 - Mar 2027), fees due
 * on the 5th. A student who joins in Oct therefore has Oct, Nov, Dec due and Jan - Mar upcoming.
 */
const FEE = 150000;
const TODAY = '2026-12-14';

async function world() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx, 'Std 10 Evening', FEE);
  return { ctx, owner, staff, batch, http: ctx.http(owner.cookie) };
}
type World = Awaited<ReturnType<typeof world>>;

const form = (batchId: string, extra: Record<string, unknown> = {}) => ({
  name: 'Aarav Sharma',
  fatherName: 'Rajesh Sharma',
  fatherPhone: '98765 43210',
  batchId,
  ...extra,
});

async function create(w: World, extra: Record<string, unknown> = {}): Promise<StudentCreated> {
  const res = await w.http.post('/api/students', form(w.batch.id, extra));
  expect(res.status).toBe(201);
  return res.json;
}

async function signIn(ctx: TestContext, loginId: string, password: string) {
  const res = await ctx.http().post('/api/auth/login', { loginId, password });
  return { res, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0]! };
}

const chargesOf = (ctx: TestContext, studentId: string) =>
  ctx.db.select().from(feeCharges).where(eq(feeCharges.studentId, studentId)).all();
const planOf = (ctx: TestContext, studentId: string) =>
  ctx.db.select().from(feePlans).where(eq(feePlans.studentId, studentId)).get();
const auditActions = (ctx: TestContext) =>
  ctx.db
    .select()
    .from(auditLog)
    .all()
    .map((a) => a.action);

describe('create student', () => {
  it('admits a student: number, family login, enrollment, fee plan and charges in one go', async () => {
    const w = await world();
    const { student, credentials } = await create(w, { joinedOn: '2026-10-05', school: 'DPS' });

    expect(student).toMatchObject({
      admissionNo: 'IQ0001',
      name: 'Aarav Sharma',
      status: 'active',
      fatherPhone: '9876543210', // "98765 43210" normalised
      primaryContact: 'father',
      joinedOn: '2026-10-05',
      school: 'DPS',
      loginId: 'IQ0001',
      batches: [{ id: w.batch.id, name: 'Std 10 Evening' }],
    });
    expect(student.enrollments).toEqual([
      {
        id: expect.any(String),
        batchId: w.batch.id,
        batchName: 'Std 10 Evening',
        academicYearLabel: '2026-27',
        status: 'active',
        joinedOn: '2026-10-05',
      },
    ]);
    expect(credentials.loginId).toBe('IQ0001');
    expect(credentials.tempPassword).toMatch(/^[a-z2-9]{8}$/);

    const family = w.ctx.db.select().from(users).where(eq(users.loginId, 'iq0001')).get()!;
    expect(family).toMatchObject({
      role: 'family',
      name: 'Aarav Sharma',
      mustChangePassword: true,
    });
    expect(family.passwordHash).not.toContain(credentials.tempPassword);
    expect(
      w.ctx.db.select().from(studentAccess).where(eq(studentAccess.studentId, student.id)).all(),
    ).toEqual([{ userId: family.id, studentId: student.id }]);

    // Fee plan from the join month to the end of the year, at the batch default.
    expect(planOf(w.ctx, student.id)).toMatchObject({
      monthlyFee: FEE,
      firstPeriod: '2026-10',
      lastPeriod: '2027-03',
    });
    const charges = chargesOf(w.ctx, student.id);
    expect(charges.map((c) => c.period)).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
    expect(charges.every((c) => c.amount === FEE && c.voidedAt === null)).toBe(true);
    expect(charges[0]).toMatchObject({ label: 'Oct 2026', dueOn: '2026-10-05' });
  });

  it('defaults joinedOn to today (IST) and starts charging from that month', async () => {
    const w = await world();
    const { student } = await create(w);
    expect(student.joinedOn).toBe(TODAY);
    expect(chargesOf(w.ctx, student.id).map((c) => c.period)).toEqual([
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
  });

  it('takes the fee from the request when given, including 0 (no monthly fee)', async () => {
    const w = await world();
    const override = await create(w, { monthlyFee: 120000, joinedOn: '2027-01-10' });
    expect(planOf(w.ctx, override.student.id)?.monthlyFee).toBe(120000);
    expect(chargesOf(w.ctx, override.student.id).map((c) => c.amount)).toEqual([
      120000, 120000, 120000,
    ]);

    const free = await create(w, { monthlyFee: 0 });
    expect(planOf(w.ctx, free.student.id)?.monthlyFee).toBe(0);
    expect(chargesOf(w.ctx, free.student.id)).toEqual([]);

    // null / omitted both mean "use the batch default"
    const dflt = await create(w, { monthlyFee: null });
    expect(planOf(w.ctx, dflt.student.id)?.monthlyFee).toBe(FEE);
  });

  it('accepts a minimal body: every optional field may be left out', async () => {
    const w = await world();
    const res = await w.http.post('/api/students', {
      name: 'Zoya Khan',
      fatherPhone: '9123456780',
      batchId: w.batch.id,
    });
    expect(res.status).toBe(201);
    expect(res.json.student).toMatchObject({
      gender: null,
      dob: null,
      school: null,
      address: null,
      fatherName: null,
      motherName: null,
      motherPhone: null,
      altPhone: null,
      notes: null,
      primaryContact: 'father',
    });
  });

  it('issues sequential admission numbers and honours the prefix at issue time', async () => {
    const w = await world();
    const numbers = [];
    for (let i = 0; i < 3; i++) numbers.push((await create(w)).student.admissionNo);
    expect(numbers).toEqual(['IQ0001', 'IQ0002', 'IQ0003']);

    const institute = await w.http.get('/api/institute');
    await w.http.put('/api/institute', { ...institute.json, admissionPrefix: 'AB' });
    expect((await create(w)).student.admissionNo).toBe('AB0004');
    expect(w.ctx.db.select({ n: students.admissionNo }).from(students).all()).toHaveLength(4);
  });

  it('30 concurrent admissions get 30 unique, gap-free numbers and logins', async () => {
    const w = await world();
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        w.http.post('/api/students', form(w.batch.id, { name: `Student ${i + 1}` })),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(30).fill(201));
    const numbers = results.map((r) => r.json.student.admissionNo as string).sort();
    expect(numbers).toEqual(
      Array.from({ length: 30 }, (_, i) => `IQ${String(i + 1).padStart(4, '0')}`),
    );
    expect(new Set(results.map((r) => r.json.credentials.tempPassword)).size).toBe(30);
    expect(
      w.ctx.db.select().from(counters).where(eq(counters.name, 'admission')).get()?.value,
    ).toBe(30);
    const familyLogins = w.ctx.db.select().from(users).where(eq(users.role, 'family')).all();
    expect(familyLogins).toHaveLength(30);
  });

  it('family signs in with the temp password and must change it before anything else', async () => {
    const w = await world();
    const { student, credentials } = await create(w);

    // sign-in ignores case, like every login
    const { res, cookie } = await signIn(w.ctx, 'iq0001', credentials.tempPassword);
    expect(res.status).toBe(200);
    expect(res.json.user).toMatchObject({ role: 'family', mustChangePassword: true });

    const blocked = await w.ctx.http(cookie).get(`/api/students/${student.id}`);
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const me = await w.ctx.http(cookie).get('/api/auth/me');
    expect(me.json.students.map((s: { id: string }) => s.id)).toEqual([student.id]);

    const changed = await w.ctx.http(cookie).post('/api/auth/change-password', {
      currentPassword: credentials.tempPassword,
      newPassword: 'a-brand-new-pass',
    });
    expect(changed.status).toBe(200);
    expect((await w.ctx.http(cookie).get(`/api/students/${student.id}`)).status).toBe(200);
  });

  it('audits the admission without leaking the password', async () => {
    const w = await world();
    const { student, credentials } = await create(w);
    const rows = w.ctx.db.select().from(auditLog).all();
    const created = rows.find((a) => a.action === 'student.created')!;
    expect(created).toMatchObject({
      entity: 'student',
      entityId: student.id,
      actorName: 'Olivia Owner',
    });
    expect(created.summary).toContain('IQ0001');
    expect(rows.map((a) => a.action)).toContain('fee.plan_set');
    expect(JSON.stringify(rows)).not.toContain(credentials.tempPassword);
  });

  it('allows a duplicate-looking student (same name and phone)', async () => {
    const w = await world();
    const a = await create(w);
    const b = await create(w);
    expect(b.student.admissionNo).not.toBe(a.student.admissionNo);
  });

  it('validates the body and stores nothing when it is refused', async () => {
    const w = await world();
    const post = (extra: Record<string, unknown>) =>
      w.http.post('/api/students', form(w.batch.id, extra));

    expect((await post({ name: 'A' })).status).toBe(422);
    expect((await post({ fatherPhone: '12345' })).status).toBe(422);
    expect((await post({ dob: '2026-02-30' })).status).toBe(422);
    expect((await post({ joinedOn: 'yesterday' })).status).toBe(422);
    expect((await post({ monthlyFee: -1 })).status).toBe(422);
    expect((await post({ monthlyFee: 1500.5 })).status).toBe(422);
    expect((await post({ gender: 'robot' })).status).toBe(422);
    expect((await post({ primaryContact: 'uncle' })).status).toBe(422);

    const noPhone = await w.http.post('/api/students', {
      name: 'No Phone',
      batchId: w.batch.id,
    });
    expect(noPhone.status).toBe(422);
    expect(noPhone.json.error.fields.fatherPhone).toMatch(/phone/i);

    const ghost = await post({ batchId: 'nope' });
    expect(ghost.status).toBe(404);
    expect(ghost.json.error.code).toBe('BATCH_NOT_FOUND');

    expect(w.ctx.db.select().from(students).all()).toEqual([]);
    expect(
      w.ctx.db.select().from(counters).where(eq(counters.name, 'admission')).get()?.value,
    ).toBe(0);
    // the refused attempts used no admission numbers
    expect((await create(w)).student.admissionNo).toBe('IQ0001');
  });

  it('refuses an inactive batch', async () => {
    const w = await world();
    const closed = seedBatch(w.ctx, 'Old batch');
    await w.http.patch(`/api/batches/${closed.id}`, { active: false });
    const res = await w.http.post('/api/students', form(closed.id));
    expect(res.status).toBe(409);
    expect(res.json.error).toMatchObject({
      code: 'BATCH_INACTIVE',
      fields: { batchId: expect.any(String) },
    });
    expect(w.ctx.db.select().from(students).all()).toEqual([]);
  });
});

describe('list students', () => {
  async function roster(w: World) {
    const second = seedBatch(w.ctx, 'Std 9 Morning', 90000);
    const zoya = await create(w, {
      name: 'zoya Khan',
      fatherPhone: '9123456780',
      joinedOn: '2026-10-05',
    });
    const aarav = await create(w, { name: 'Aarav Sharma', joinedOn: '2027-01-10' });
    const meera = await create(w, {
      name: 'Meera Iyer',
      fatherPhone: null,
      motherName: 'Lakshmi Iyer',
      motherPhone: '8123456789',
      altPhone: '7012345678',
      primaryContact: 'mother',
      batchId: second.id,
    });
    return { second, zoya: zoya.student, aarav: aarav.student, meera: meera.student };
  }
  const list = async (w: World, query = '', cookie = w.owner.cookie) =>
    w.ctx.http(cookie).get(`/api/students${query}`);
  const names = (res: { json: { items: StudentListItem[] } }) => res.json.items.map((s) => s.name);

  it('orders by name ignoring case and reports the total', async () => {
    const w = await world();
    await roster(w);
    const res = await list(w);
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Aarav Sharma', 'Meera Iyer', 'zoya Khan']);
    expect(res.json.total).toBe(3);
    expect(res.json.items[0]).toMatchObject({
      admissionNo: 'IQ0002',
      status: 'active',
      batches: [{ name: 'Std 10 Evening' }],
      fatherName: 'Rajesh Sharma',
      fatherPhone: '9876543210',
    });
  });

  it('searches name, admission number and any phone, case-insensitively', async () => {
    const w = await world();
    await roster(w);
    expect(names(await list(w, '?q=AAR'))).toEqual(['Aarav Sharma']);
    expect(names(await list(w, '?q=iq0003'))).toEqual(['Meera Iyer']);
    expect(names(await list(w, '?q=KHAN'))).toEqual(['zoya Khan']);
    expect(names(await list(w, '?q=3456780'))).toEqual(['zoya Khan']); // father phone, partial
    expect(names(await list(w, '?q=98765%2043210'))).toEqual(['Aarav Sharma']); // pasted with a space
    expect(names(await list(w, '?q=8123456789'))).toEqual(['Meera Iyer']); // mother phone
    expect(names(await list(w, '?q=7012345678'))).toEqual(['Meera Iyer']); // alternate phone
    expect(names(await list(w, '?q=nobody'))).toEqual([]);
    // LIKE wildcards are plain characters here
    expect(names(await list(w, '?q=%25'))).toEqual([]);
    expect(names(await list(w, '?q=_'))).toEqual([]);
    expect(names(await list(w, '?q=-'))).toEqual([]);
  });

  it('filters by active enrollment and by status; blank filters are ignored', async () => {
    const w = await world();
    const { second, zoya, meera } = await roster(w);
    expect(names(await list(w, `?batchId=${second.id}`))).toEqual(['Meera Iyer']);
    expect(names(await list(w, `?batchId=${w.batch.id}`))).toEqual(['Aarav Sharma', 'zoya Khan']);

    await w.http.delete(`/api/students/${zoya.id}/enrollments/${w.batch.id}`);
    expect(names(await list(w, `?batchId=${w.batch.id}`))).toEqual(['Aarav Sharma']);

    await w.http.patch(`/api/students/${meera.id}`, { status: 'inactive' });
    expect(names(await list(w, '?status=inactive'))).toEqual(['Meera Iyer']);
    expect(names(await list(w, '?status=active'))).toEqual(['Aarav Sharma', 'zoya Khan']);
    expect(names(await list(w, `?status=active&batchId=${second.id}`))).toEqual([]);
    expect(await list(w, '?q=&batchId=&status=').then((r) => r.json.total)).toBe(3);
    expect((await list(w, '?status=gone')).status).toBe(422);
  });

  it('pages with limit and offset; total ignores the page', async () => {
    const w = await world();
    for (let i = 1; i <= 5; i++) await create(w, { name: `Student ${i}` });
    const page = await list(w, '?limit=2&offset=2');
    expect(names(page)).toEqual(['Student 3', 'Student 4']);
    expect(page.json.total).toBe(5);
    expect(names(await list(w, '?limit=2&offset=4'))).toEqual(['Student 5']);
    expect(names(await list(w, '?limit=2&offset=9'))).toEqual([]);
    expect((await list(w)).json.items).toHaveLength(5);
    expect((await list(w, '?limit=200')).status).toBe(200);
    for (const bad of ['?limit=201', '?limit=0', '?limit=abc', '?offset=-1']) {
      expect((await list(w, bad)).status, bad).toBe(422);
    }
  });

  it('picks the contact phone from the primary contact, falling back to any number', async () => {
    const w = await world();
    const { meera } = await roster(w);
    await w.http.post('/api/students', {
      name: 'Only Alt',
      altPhone: '9000011111',
      batchId: w.batch.id,
    });
    const items = (await list(w)).json.items as StudentListItem[];
    const phone = (name: string) => items.find((s) => s.name === name)?.contactPhone;
    expect(phone('Meera Iyer')).toBe('8123456789'); // mother is the primary contact
    expect(phone('Aarav Sharma')).toBe('9876543210');
    expect(phone('Only Alt')).toBe('9000011111');

    await w.http.patch(`/api/students/${meera.id}`, { primaryContact: 'father', motherPhone: '' });
    const after = (await list(w, '?q=meera')).json.items[0] as StudentListItem;
    expect(after.contactPhone).toBe('7012345678'); // no father/mother phone left: alternate
  });

  it('shows outstanding fees to the owner only', async () => {
    const w = await world();
    const { zoya, aarav } = await roster(w);
    const owner = (await list(w)).json.items as StudentListItem[];
    expect(owner.find((s) => s.id === zoya.id)?.outstanding).toBe(3 * FEE); // Oct, Nov, Dec due
    expect(owner.find((s) => s.id === aarav.id)?.outstanding).toBe(0); // joins in January
    expect(owner.every((s) => typeof s.outstanding === 'number')).toBe(true);

    const staff = await list(w, '', w.staff.cookie);
    expect(staff.status).toBe(200);
    for (const item of staff.json.items) {
      expect(Object.keys(item).sort()).toEqual([
        'admissionNo',
        'batches',
        'contactPhone',
        'fatherName',
        'fatherPhone',
        'id',
        'motherName',
        'motherPhone',
        'name',
        'status',
      ]);
    }
    expect(JSON.stringify(staff.json)).not.toMatch(/outstanding/i);
  });

  it('is closed to families and signed-out callers', async () => {
    const w = await world();
    await roster(w);
    const sam = await seedStudent(w.ctx, w.batch.id);
    expect((await list(w, '', sam.family.cookie)).status).toBe(403);
    expect((await w.ctx.http().get('/api/students')).status).toBe(401);
  });
});

describe('student detail', () => {
  it('shows the login id to owner and staff, but not to the family', async () => {
    const w = await world();
    const { student } = await create(w);
    const owner = await w.http.get(`/api/students/${student.id}`);
    expect(owner.status).toBe(200);
    expect(owner.json).toEqual(student);
    const staff = await w.ctx.http(w.staff.cookie).get(`/api/students/${student.id}`);
    expect(staff.json.loginId).toBe('IQ0001');

    const sam = await seedStudent(w.ctx, w.batch.id, { name: 'Sam Family' });
    const own = await w.ctx.http(sam.family.cookie).get(`/api/students/${sam.id}`);
    expect(own.status).toBe(200);
    expect(own.json).toMatchObject({
      name: 'Sam Family',
      enrollments: [
        { batchName: 'Std 10 Evening', academicYearLabel: '2026-27', status: 'active' },
      ],
    });
    expect(own.json).not.toHaveProperty('loginId');
  });

  it('answers 404 to a family asking about another family, same as for a missing student', async () => {
    const w = await world();
    const a = await seedStudent(w.ctx, w.batch.id, { name: 'Alpha' });
    const b = await seedStudent(w.ctx, w.batch.id, { name: 'Beta' });
    const other = await w.ctx.http(a.family.cookie).get(`/api/students/${b.id}`);
    const missing = await w.ctx.http(a.family.cookie).get('/api/students/nope');
    expect(other.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(other.json).toEqual(missing.json);
    expect((await w.http.get('/api/students/nope')).status).toBe(404);
    expect((await w.ctx.http().get(`/api/students/${a.id}`)).status).toBe(401);
  });

  it('lists every enrollment with its status', async () => {
    const w = await world();
    const { student } = await create(w, { joinedOn: '2026-10-05' });
    const other = seedBatch(w.ctx, 'Std 9 Morning');
    await w.http.post(`/api/students/${student.id}/enrollments`, { batchId: other.id });
    await w.http.delete(`/api/students/${student.id}/enrollments/${w.batch.id}`);
    const detail = (await w.http.get(`/api/students/${student.id}`)).json as StudentDetail;
    expect(detail.enrollments.map((e) => [e.batchName, e.status])).toEqual([
      ['Std 10 Evening', 'withdrawn'],
      ['Std 9 Morning', 'active'],
    ]);
    expect(detail.batches).toEqual([{ id: other.id, name: 'Std 9 Morning' }]);
  });
});

describe('update student', () => {
  it('changes only what was sent, and never resets the primary contact', async () => {
    const w = await world();
    const { student } = await create(w, {
      motherName: 'Sunita',
      motherPhone: '9876501234',
      primaryContact: 'mother',
      school: 'DPS',
    });
    const res = await w.http.patch(`/api/students/${student.id}`, { school: 'St Mary' });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ...student, school: 'St Mary' });
    expect(res.json.primaryContact).toBe('mother');
  });

  it('audits the names of the changed fields, not the record', async () => {
    const w = await world();
    const { student } = await create(w, { address: '12 MG Road' });
    await w.http.patch(`/api/students/${student.id}`, {
      school: 'St Mary',
      address: '99 Secret Lane',
      motherPhone: '9876501234',
      name: 'Aarav S Sharma',
    });
    const entry = w.ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'student.updated'))
      .get()!;
    expect(JSON.parse(entry.details!)).toEqual({
      fields: ['name', 'school', 'address', 'motherPhone'],
    });
    expect(entry).toMatchObject({
      entity: 'student',
      entityId: student.id,
      actorName: 'Olivia Owner',
    });
    expect(entry.summary).toContain('IQ0001');
    const everything = JSON.stringify(entry);
    for (const secret of ['Secret Lane', 'St Mary', '9876501234', 'Aarav S Sharma']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('does nothing, and audits nothing, when no value actually changes', async () => {
    const w = await world();
    const { student } = await create(w);
    const before = w.ctx.db.select().from(students).where(eq(students.id, student.id)).get()!;
    const auditBefore = auditActions(w.ctx).length;
    w.ctx.setNow('2026-12-15T06:30:00Z');
    for (const body of [
      {},
      { name: 'Aarav Sharma' },
      { school: '' },
      { primaryContact: 'father' },
    ]) {
      const res = await w.http.patch(`/api/students/${student.id}`, body);
      expect(res.status).toBe(200);
      expect(res.json).toEqual(student);
    }
    expect(auditActions(w.ctx)).toHaveLength(auditBefore);
    expect(w.ctx.db.select().from(students).where(eq(students.id, student.id)).get()).toEqual(
      before,
    );
  });

  it('clears optional fields with "" or null and keeps the family login name in step', async () => {
    const w = await world();
    const { student } = await create(w, { school: 'DPS', notes: 'Left-handed', dob: '2011-05-21' });
    const res = await w.http.patch(`/api/students/${student.id}`, {
      school: '',
      notes: null,
      dob: '',
      name: 'Aarav Kumar Sharma',
    });
    expect(res.json).toMatchObject({
      school: null,
      notes: null,
      dob: null,
      name: 'Aarav Kumar Sharma',
    });
    const family = w.ctx.db.select().from(users).where(eq(users.loginId, 'iq0001')).get()!;
    expect(family.name).toBe('Aarav Kumar Sharma');
  });

  it('will not remove the last phone number', async () => {
    const w = await world();
    const { student } = await create(w, { motherPhone: '9876501234' });
    const one = await w.http.patch(`/api/students/${student.id}`, { fatherPhone: '' });
    expect(one.status).toBe(200);
    expect(one.json.fatherPhone).toBeNull();
    const none = await w.http.patch(`/api/students/${student.id}`, { motherPhone: null });
    expect(none.status).toBe(422);
    expect(none.json.error.fields.fatherPhone).toMatch(/phone/i);
    expect((await w.http.get(`/api/students/${student.id}`)).json.motherPhone).toBe('9876501234');
  });

  it('validates the body', async () => {
    const w = await world();
    const { student } = await create(w);
    for (const body of [
      { name: 'A' },
      { fatherPhone: '12345' },
      { status: 'deleted' },
      { dob: '2026-13-01' },
      { gender: 'robot' },
      { primaryContact: 'uncle' },
    ]) {
      expect(
        (await w.http.patch(`/api/students/${student.id}`, body)).status,
        JSON.stringify(body),
      ).toBe(422);
    }
  });

  it('marking a student inactive leaves enrollments and the family login alone', async () => {
    const w = await world();
    const { student, credentials } = await create(w, { joinedOn: '2026-10-05' });
    const res = await w.http.patch(`/api/students/${student.id}`, { status: 'inactive' });
    expect(res.json.status).toBe('inactive');
    expect(res.json.enrollments.map((e: { status: string }) => e.status)).toEqual(['active']);
    expect(res.json.batches).toHaveLength(1);

    const family = w.ctx.db.select().from(users).where(eq(users.loginId, 'iq0001')).get()!;
    expect(family.active).toBe(true);
    const { cookie } = await signIn(w.ctx, 'iq0001', credentials.tempPassword);
    await w.ctx.http(cookie).post('/api/auth/change-password', {
      currentPassword: credentials.tempPassword,
      newPassword: 'a-brand-new-pass',
    });
    expect((await w.ctx.http(cookie).get(`/api/students/${student.id}/fees`)).status).toBe(200);

    const entry = w.ctx.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'student.updated'))
      .get()!;
    expect(entry.summary).toContain('status active to inactive');
    const back = await w.http.patch(`/api/students/${student.id}`, { status: 'active' });
    expect(back.json.status).toBe('active');
  });

  it('is owner-only and 404s for an unknown student', async () => {
    const w = await world();
    const { student } = await create(w);
    expect((await w.http.patch('/api/students/nope', { school: 'x' })).status).toBe(404);
    const staff = await w.ctx
      .http(w.staff.cookie)
      .patch(`/api/students/${student.id}`, { school: 'x' });
    expect(staff.status).toBe(403);
    expect((await w.http.get(`/api/students/${student.id}`)).json.school).toBeNull();
  });
});

describe('enrollments', () => {
  it('adds a second batch without touching the fee plan', async () => {
    const w = await world();
    const { student } = await create(w, { joinedOn: '2026-10-05' });
    const other = seedBatch(w.ctx, 'Std 9 Morning', 90000);
    const plan = planOf(w.ctx, student.id);
    const charges = chargesOf(w.ctx, student.id);

    const res = await w.http.post(`/api/students/${student.id}/enrollments`, { batchId: other.id });
    expect(res.status).toBe(200);
    expect(res.json.batches.map((b: { name: string }) => b.name)).toEqual([
      'Std 10 Evening',
      'Std 9 Morning',
    ]);
    expect(planOf(w.ctx, student.id)).toEqual(plan);
    expect(chargesOf(w.ctx, student.id)).toEqual(charges);
    expect(auditActions(w.ctx)).toContain('student.enrolled');
  });

  it('refuses a batch the student is already in, an unknown one and an inactive one', async () => {
    const w = await world();
    const { student } = await create(w);
    const again = await w.http.post(`/api/students/${student.id}/enrollments`, {
      batchId: w.batch.id,
    });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('ALREADY_ENROLLED');

    const ghost = await w.http.post(`/api/students/${student.id}/enrollments`, { batchId: 'nope' });
    expect(ghost.status).toBe(404);

    const closed = seedBatch(w.ctx, 'Closed');
    await w.http.patch(`/api/batches/${closed.id}`, { active: false });
    const inactive = await w.http.post(`/api/students/${student.id}/enrollments`, {
      batchId: closed.id,
    });
    expect(inactive.status).toBe(409);
    expect(inactive.json.error.code).toBe('BATCH_INACTIVE');

    expect((await w.http.post(`/api/students/${student.id}/enrollments`, {})).status).toBe(422);
    expect(
      (await w.http.post('/api/students/nope/enrollments', { batchId: w.batch.id })).status,
    ).toBe(404);
    expect(w.ctx.db.select().from(enrollments).all()).toHaveLength(1);
  });

  it('withdraws with today as leftOn, then re-activates the same enrollment', async () => {
    const w = await world();
    const { student } = await create(w, { joinedOn: '2026-10-05' });
    const original = student.enrollments[0]!;
    const fees = [planOf(w.ctx, student.id), chargesOf(w.ctx, student.id)];

    const out = await w.http.delete(`/api/students/${student.id}/enrollments/${w.batch.id}`);
    expect(out.status).toBe(200);
    expect(out.json.batches).toEqual([]);
    expect(out.json.enrollments[0]).toMatchObject({ id: original.id, status: 'withdrawn' });
    expect(
      w.ctx.db.select().from(enrollments).where(eq(enrollments.id, original.id)).get(),
    ).toMatchObject({ status: 'withdrawn', leftOn: TODAY });

    w.ctx.setNow('2026-12-20T06:30:00Z');
    const back = await w.http.post(`/api/students/${student.id}/enrollments`, {
      batchId: w.batch.id,
    });
    expect(back.status).toBe(200);
    expect(back.json.enrollments).toHaveLength(1);
    expect(back.json.enrollments[0]).toMatchObject({ id: original.id, status: 'active' });
    expect(
      w.ctx.db.select().from(enrollments).where(eq(enrollments.id, original.id)).get(),
    ).toMatchObject({ status: 'active', leftOn: null });
    expect([planOf(w.ctx, student.id), chargesOf(w.ctx, student.id)]).toEqual(fees);
    expect(auditActions(w.ctx)).toEqual(
      expect.arrayContaining(['student.withdrawn', 'student.reenrolled']),
    );
  });

  it('re-activates a completed enrollment too', async () => {
    const w = await world();
    const { student } = await create(w);
    w.ctx.db
      .update(enrollments)
      .set({ status: 'completed', leftOn: '2026-12-01' })
      .where(eq(enrollments.studentId, student.id))
      .run();
    const res = await w.http.post(`/api/students/${student.id}/enrollments`, {
      batchId: w.batch.id,
    });
    expect(res.json.enrollments[0]).toMatchObject({ status: 'active' });
    expect(w.ctx.db.select().from(enrollments).get()?.leftOn).toBeNull();
  });

  it('404s when there is no active enrollment to withdraw', async () => {
    const w = await world();
    const { student } = await create(w);
    const other = seedBatch(w.ctx, 'Std 9 Morning');
    const never = await w.http.delete(`/api/students/${student.id}/enrollments/${other.id}`);
    expect(never.status).toBe(404);
    expect(never.json.error.code).toBe('ENROLLMENT_NOT_FOUND');
    await w.http.delete(`/api/students/${student.id}/enrollments/${w.batch.id}`);
    const twice = await w.http.delete(`/api/students/${student.id}/enrollments/${w.batch.id}`);
    expect(twice.status).toBe(404);
    expect(
      w.ctx.db
        .select()
        .from(enrollments)
        .where(and(eq(enrollments.studentId, student.id), eq(enrollments.batchId, w.batch.id)))
        .get()?.leftOn,
    ).toBe(TODAY);
    expect((await w.http.delete(`/api/students/nope/enrollments/${w.batch.id}`)).status).toBe(404);
  });
});

describe('reset family password', () => {
  it('issues a new temp password, forces a change and ends every session', async () => {
    const w = await world();
    const { student, credentials } = await create(w);
    const first = await signIn(w.ctx, credentials.loginId, credentials.tempPassword);
    await w.ctx.http(first.cookie).post('/api/auth/change-password', {
      currentPassword: credentials.tempPassword,
      newPassword: 'chosen-by-parent',
    });

    const res = await w.http.post(`/api/students/${student.id}/reset-password`);
    expect(res.status).toBe(200);
    const fresh = res.json.credentials;
    expect(fresh.loginId).toBe('IQ0001');
    expect(fresh.tempPassword).toMatch(/^[a-z2-9]{8}$/);

    expect((await w.ctx.http(first.cookie).get('/api/auth/me')).status).toBe(401); // session ended
    expect((await signIn(w.ctx, 'IQ0001', 'chosen-by-parent')).res.status).toBe(401);
    const again = await signIn(w.ctx, 'IQ0001', fresh.tempPassword);
    expect(again.res.status).toBe(200);
    expect(again.res.json.user.mustChangePassword).toBe(true);

    const rows = w.ctx.db.select().from(auditLog).all();
    expect(rows.map((a) => a.action)).toContain('user.password_reset');
    expect(JSON.stringify(rows)).not.toContain(fresh.tempPassword);
    const familyId = w.ctx.db.select().from(users).where(eq(users.loginId, 'iq0001')).get()!.id;
    expect(
      w.ctx.db.select().from(sessions).where(eq(sessions.userId, familyId)).all(),
    ).toHaveLength(1); // only the new sign-in
  });

  it('404s for an unknown student or one without a family login', async () => {
    const w = await world();
    expect((await w.http.post('/api/students/nope/reset-password')).status).toBe(404);
    const { student } = await create(w);
    w.ctx.db.delete(studentAccess).where(eq(studentAccess.studentId, student.id)).run();
    const res = await w.http.post(`/api/students/${student.id}/reset-password`);
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe('NO_FAMILY_LOGIN');
  });
});

describe('authorization matrix', () => {
  it('only the owner may write; staff may read; families only read their own child', async () => {
    const w = await world();
    const { student } = await create(w);
    const sam = await seedStudent(w.ctx, w.batch.id, { name: 'Sam Family' });
    const id = student.id;
    const writes: [string, string, unknown?][] = [
      ['post', '/api/students', form(w.batch.id)],
      ['patch', `/api/students/${id}`, { school: 'x' }],
      ['post', `/api/students/${id}/enrollments`, { batchId: w.batch.id }],
      ['delete', `/api/students/${id}/enrollments/${w.batch.id}`],
      ['post', `/api/students/${id}/reset-password`],
      ['post', '/api/students/import/preview', { rows: [{}] }],
      ['post', '/api/students/import/commit', { rows: [{}] }],
      ['get', '/api/students/import/template'],
    ];
    const call = (cookie: string | undefined, [method, path, body]: [string, string, unknown?]) =>
      (w.ctx.http(cookie) as any)[method](path, body) as Promise<{ status: number }>;

    for (const endpoint of writes) {
      const label = `${endpoint[0]} ${endpoint[1]}`;
      expect((await call(undefined, endpoint)).status, `anon ${label}`).toBe(401);
      expect((await call(w.staff.cookie, endpoint)).status, `staff ${label}`).toBe(403);
      expect((await call(sam.family.cookie, endpoint)).status, `family ${label}`).toBe(403);
    }
    // the refused calls changed nothing
    expect(w.ctx.db.select().from(students).all()).toHaveLength(2);
    expect(w.ctx.db.select().from(users).where(eq(users.role, 'family')).all()).toHaveLength(2);

    expect((await w.ctx.http(w.staff.cookie).get('/api/students')).status).toBe(200);
    expect((await w.ctx.http(w.staff.cookie).get(`/api/students/${id}`)).status).toBe(200);
    expect((await w.ctx.http(sam.family.cookie).get('/api/students')).status).toBe(403);
    expect((await w.ctx.http(sam.family.cookie).get(`/api/students/${sam.id}`)).status).toBe(200);
    expect((await w.ctx.http(sam.family.cookie).get(`/api/students/${id}`)).status).toBe(404);
  });

  it('blocks owner and staff who still hold a temporary password', async () => {
    const w = await world();
    const { student } = await create(w);
    // A staff member created through the API must change the temp password before using anything.
    const made = await w.http.post('/api/users/staff', { name: 'New Staff', phone: '9000000077' });
    const { res, cookie } = await signIn(w.ctx, '9000000077', made.json.credentials.tempPassword);
    expect(res.status).toBe(200);
    const blocked = await w.ctx.http(cookie).get('/api/students');
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await w.ctx.http(cookie).get(`/api/students/${student.id}`)).status).toBe(403);
  });
});
