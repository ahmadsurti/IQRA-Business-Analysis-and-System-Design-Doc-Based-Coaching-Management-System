import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { academicYears, auditLog, batches, enrollments, feePlans } from '../src/db/schema';
import { newId } from '../src/lib/ids';
import { findCurrentYear } from '../src/modules/academics/current-year';
import { rangesOverlap } from '../src/modules/academics/service';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

// The test context starts with the 2026-27 year (2026-04-01 to 2027-03-31) as current.
const NEXT_YEAR = { startsOn: '2027-04-01', endsOn: '2028-03-31' };

async function setup() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx, 'Std 10 Evening', 150000);
  const student = await seedStudent(ctx, batch.id);
  return { ctx, owner, staff, batch, student, year: findCurrentYear(ctx.db)! };
}

const audits = (ctx: TestContext, action: string) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, action)).all();

async function createYear(ctx: TestContext, cookie: string, body = NEXT_YEAR) {
  const res = await ctx.http(cookie).post('/api/academic-years', body);
  expect(res.status).toBe(201);
  return res.json as { id: string; label: string; startsOn: string; endsOn: string };
}

describe('rangesOverlap', () => {
  const a = { startsOn: '2026-04-01', endsOn: '2027-03-31' };
  it('treats sharing a single day as overlapping', () => {
    expect(rangesOverlap(a, { startsOn: '2027-03-31', endsOn: '2028-03-30' })).toBe(true);
    expect(rangesOverlap(a, { startsOn: '2025-04-01', endsOn: '2026-04-01' })).toBe(true);
  });
  it('detects containment in both directions', () => {
    expect(rangesOverlap(a, { startsOn: '2026-06-01', endsOn: '2026-08-01' })).toBe(true);
    expect(rangesOverlap(a, { startsOn: '2020-01-01', endsOn: '2030-01-01' })).toBe(true);
  });
  it('allows ranges that merely touch end to start', () => {
    expect(rangesOverlap(a, { startsOn: '2027-04-01', endsOn: '2028-03-31' })).toBe(false);
    expect(rangesOverlap(a, { startsOn: '2025-04-01', endsOn: '2026-03-31' })).toBe(false);
  });
});

describe('GET /academic-years', () => {
  it('lists newest first by start date for any signed-in role', async () => {
    const { ctx, owner, staff, student } = await setup();
    await createYear(ctx, owner.cookie);
    await createYear(ctx, owner.cookie, { startsOn: '2025-04-01', endsOn: '2026-03-31' });

    for (const cookie of [owner.cookie, staff.cookie, student.family.cookie]) {
      const res = await ctx.http(cookie).get('/api/academic-years');
      expect(res.status).toBe(200);
      expect(res.json.items.map((y: { label: string }) => y.label)).toEqual([
        '2027-28',
        '2026-27',
        '2025-26',
      ]);
      expect(res.json.items.map((y: { isCurrent: boolean }) => y.isCurrent)).toEqual([
        false,
        true,
        false,
      ]);
    }
    expect(
      Object.keys((await ctx.http(owner.cookie).get('/api/academic-years')).json.items[0]),
    ).toEqual(['id', 'label', 'startsOn', 'endsOn', 'isCurrent']);
  });

  it('refuses signed-out callers', async () => {
    const { ctx } = await setup();
    expect((await ctx.http().get('/api/academic-years')).status).toBe(401);
  });
});

describe('POST /academic-years', () => {
  it('creates a non-current year with a derived label and audits it', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/academic-years', NEXT_YEAR);
    expect(res.status).toBe(201);
    expect(res.json).toEqual({
      id: expect.any(String),
      label: '2027-28',
      ...NEXT_YEAR,
      isCurrent: false,
    });
    expect(findCurrentYear(ctx.db)!.label).toBe('2026-27');

    const [entry] = audits(ctx, 'academic_year.created');
    expect(entry).toMatchObject({
      actorId: owner.id,
      entity: 'academic_year',
      entityId: res.json.id,
    });
    expect(entry!.summary).toContain('2027-28');
  });

  it('derives the label from the start date, not from April', async () => {
    const { ctx, owner } = await setup();
    const year = await createYear(ctx, owner.cookie, {
      startsOn: '2028-06-01',
      endsOn: '2029-05-31',
    });
    expect(year.label).toBe('2028-29');
  });

  it('rejects a label that already exists, even when the dates do not overlap', async () => {
    const { ctx, owner } = await setup();
    await createYear(ctx, owner.cookie, { startsOn: '2027-04-01', endsOn: '2028-03-31' });
    const res = await ctx
      .http(owner.cookie)
      .post('/api/academic-years', { startsOn: '2027-01-01', endsOn: '2027-03-31' }); // also "2027-28"
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe('YEAR_EXISTS');
    expect(res.json.error.fields.startsOn).toContain('2027-28');
  });

  it.each([
    ['starts inside an existing year', { startsOn: '2027-02-01', endsOn: '2027-09-30' }],
    ['ends on the first day of an existing year', { startsOn: '2025-10-01', endsOn: '2026-04-01' }],
    [
      'starts on the last day of an existing year',
      { startsOn: '2027-03-31', endsOn: '2028-03-30' },
    ],
    ['sits wholly inside an existing year', { startsOn: '2027-01-01', endsOn: '2027-02-01' }],
    ['swallows an existing year', { startsOn: '2025-01-01', endsOn: '2028-12-31' }],
  ])('rejects a range that %s', async (_label, body) => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/academic-years', body);
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe('YEAR_OVERLAP');
    expect(res.json.error.message).toContain('2026-27');
    expect(ctx.db.select().from(academicYears).all()).toHaveLength(1);
  });

  it('accepts years that touch an existing one without sharing a day', async () => {
    const { ctx, owner } = await setup();
    await createYear(ctx, owner.cookie); // starts the day after 2026-27 ends
    await createYear(ctx, owner.cookie, { startsOn: '2025-04-01', endsOn: '2026-03-31' }); // ends the day before it starts
    expect(ctx.db.select().from(academicYears).all()).toHaveLength(3);
  });

  it.each([
    ['an end date equal to the start', { startsOn: '2027-04-01', endsOn: '2027-04-01' }, 'endsOn'],
    ['an end date before the start', { startsOn: '2027-04-01', endsOn: '2027-03-01' }, 'endsOn'],
    ['an impossible date', { startsOn: '2027-02-30', endsOn: '2028-03-31' }, 'startsOn'],
    ['text instead of a date', { startsOn: 'April', endsOn: '2028-03-31' }, 'startsOn'],
    ['a missing end date', { startsOn: '2027-04-01' }, 'endsOn'],
  ])('rejects %s with 422', async (_label, body, field) => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/academic-years', body);
    expect(res.status).toBe(422);
    expect(res.json.error.fields[field]).toBeTruthy();
    expect(ctx.db.select().from(academicYears).all()).toHaveLength(1);
  });

  it('refuses signed-out callers, staff and family', async () => {
    const { ctx, staff, student } = await setup();
    expect((await ctx.http().post('/api/academic-years', NEXT_YEAR)).status).toBe(401);
    expect((await ctx.http(staff.cookie).post('/api/academic-years', NEXT_YEAR)).status).toBe(403);
    expect(
      (await ctx.http(student.family.cookie).post('/api/academic-years', NEXT_YEAR)).status,
    ).toBe(403);
    expect(ctx.db.select().from(academicYears).all()).toHaveLength(1);
  });
});

describe('POST /academic-years/:id/set-current', () => {
  it('moves the current flag so exactly one year is current, and audits it', async () => {
    const { ctx, owner, year } = await setup();
    const next = await createYear(ctx, owner.cookie);

    const res = await ctx.http(owner.cookie).post(`/api/academic-years/${next.id}/set-current`);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ...next, isCurrent: true });

    const current = ctx.db
      .select()
      .from(academicYears)
      .where(eq(academicYears.isCurrent, true))
      .all();
    expect(current.map((y) => y.id)).toEqual([next.id]);
    const list = (await ctx.http(owner.cookie).get('/api/academic-years')).json.items;
    expect(list.find((y: { id: string }) => y.id === year.id).isCurrent).toBe(false);

    const [entry] = audits(ctx, 'academic_year.current_set');
    expect(entry!.summary).toBe('Current academic year changed from 2026-27 to 2027-28');
    expect(entry!.actorId).toBe(owner.id);
  });

  it('is idempotent and does not audit a no-op', async () => {
    const { ctx, owner, year } = await setup();
    const res = await ctx.http(owner.cookie).post(`/api/academic-years/${year.id}/set-current`);
    expect(res.status).toBe(200);
    expect(res.json.isCurrent).toBe(true);
    expect(audits(ctx, 'academic_year.current_set')).toHaveLength(0);
  });

  it('answers 404 for an unknown year and leaves the current one alone', async () => {
    const { ctx, owner, year } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/academic-years/nope/set-current');
    expect(res.status).toBe(404);
    expect(findCurrentYear(ctx.db)!.id).toBe(year.id);
  });

  it('rolls back completely when the audit entry cannot be written', async () => {
    const { ctx, owner, year } = await setup();
    const next = await createYear(ctx, owner.cookie);
    ctx.sqlite.exec(
      `CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log
       WHEN NEW.action = 'academic_year.current_set'
       BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`,
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await ctx.http(owner.cookie).post(`/api/academic-years/${next.id}/set-current`);
    logged.mockRestore();
    expect(res.status).toBe(500);
    expect(findCurrentYear(ctx.db)!.id).toBe(year.id);
    expect(
      ctx.db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).all(),
    ).toHaveLength(1);
  });

  it('refuses signed-out callers, staff and family', async () => {
    const { ctx, staff, student, year } = await setup();
    const path = `/api/academic-years/${year.id}/set-current`;
    expect((await ctx.http().post(path)).status).toBe(401);
    expect((await ctx.http(staff.cookie).post(path)).status).toBe(403);
    expect((await ctx.http(student.family.cookie).post(path)).status).toBe(403);
  });

  it('changes which year GET /batches shows by default', async () => {
    const { ctx, owner } = await setup();
    const next = await createYear(ctx, owner.cookie);
    await ctx
      .http(owner.cookie)
      .post('/api/batches', { academicYearId: next.id, name: 'Std 9 Morning', monthlyFee: 100000 });
    const names = async () =>
      (await ctx.http(owner.cookie).get('/api/batches')).json.items.map(
        (b: { name: string }) => b.name,
      );

    expect(await names()).toEqual(['Std 10 Evening']);
    await ctx.http(owner.cookie).post(`/api/academic-years/${next.id}/set-current`);
    expect(await names()).toEqual(['Std 9 Morning']);
  });
});

describe('GET /batches', () => {
  it('defaults to the current year and returns the full Batch shape, sorted by name', async () => {
    const { ctx, owner, staff, batch } = await setup();
    seedBatch(ctx, 'Std 8 Morning', 90000);
    const next = await createYear(ctx, owner.cookie);
    await ctx
      .http(owner.cookie)
      .post('/api/batches', { academicYearId: next.id, name: 'Next year', monthlyFee: 1 });

    for (const cookie of [owner.cookie, staff.cookie]) {
      const res = await ctx.http(cookie).get('/api/batches');
      expect(res.status).toBe(200);
      expect(res.json.items).toEqual([
        {
          id: batch.id,
          academicYearId: findCurrentYear(ctx.db)!.id,
          academicYearLabel: '2026-27',
          name: 'Std 10 Evening',
          monthlyFee: 150000,
          active: true,
          studentCount: 1,
        },
        expect.objectContaining({ name: 'Std 8 Morning', studentCount: 0, monthlyFee: 90000 }),
      ]);
    }
  });

  it('filters by yearId, and answers an empty list for an unknown year', async () => {
    const { ctx, owner } = await setup();
    const next = await createYear(ctx, owner.cookie);
    await ctx
      .http(owner.cookie)
      .post('/api/batches', { academicYearId: next.id, name: 'Next year', monthlyFee: 1 });

    const res = await ctx.http(owner.cookie).get(`/api/batches?yearId=${next.id}`);
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0]).toMatchObject({ name: 'Next year', academicYearLabel: '2027-28' });
    expect((await ctx.http(owner.cookie).get('/api/batches?yearId=nope')).json.items).toEqual([]);
  });

  it('filters by active=true|false and rejects other values', async () => {
    const { ctx, owner, batch } = await setup();
    const second = seedBatch(ctx, 'Std 9', 1);
    await ctx.http(owner.cookie).patch(`/api/batches/${second.id}`, { active: false });
    const names = async (query: string) =>
      (await ctx.http(owner.cookie).get(`/api/batches${query}`)).json.items.map(
        (b: { name: string }) => b.name,
      );

    expect(await names('')).toEqual(['Std 10 Evening', 'Std 9']);
    expect(await names('?active=true')).toEqual([batch.name]);
    expect(await names('?active=false')).toEqual(['Std 9']);
    expect((await ctx.http(owner.cookie).get('/api/batches?active=yes')).status).toBe(422);
  });

  it('counts only active enrollments', async () => {
    const { ctx, owner, batch } = await setup();
    const leaver = await seedStudent(ctx, batch.id);
    const graduate = await seedStudent(ctx, batch.id);
    await seedStudent(ctx, batch.id);
    ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, leaver.id))
      .run();
    ctx.db
      .update(enrollments)
      .set({ status: 'completed' })
      .where(eq(enrollments.studentId, graduate.id))
      .run();

    const res = await ctx.http(owner.cookie).get('/api/batches');
    expect(res.json.items[0].studentCount).toBe(2); // the setup student plus one more
  });

  it('refuses signed-out callers and family', async () => {
    const { ctx, student } = await setup();
    expect((await ctx.http().get('/api/batches')).status).toBe(401);
    expect((await ctx.http(student.family.cookie).get('/api/batches')).status).toBe(403);
  });
});

describe('POST /batches', () => {
  it('creates an active batch, returns it, and audits it', async () => {
    const { ctx, owner, year } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .post('/api/batches', { academicYearId: year.id, name: 'Std 9 Morning', monthlyFee: 120000 });
    expect(res.status).toBe(201);
    expect(res.json).toEqual({
      id: expect.any(String),
      academicYearId: year.id,
      academicYearLabel: '2026-27',
      name: 'Std 9 Morning',
      monthlyFee: 120000,
      active: true,
      studentCount: 0,
    });
    const [entry] = audits(ctx, 'batch.created');
    expect(entry).toMatchObject({ actorId: owner.id, entity: 'batch', entityId: res.json.id });
    expect(entry!.summary).toContain('Std 9 Morning');
  });

  it('can create an inactive batch and a free batch', async () => {
    const { ctx, owner, year } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/batches', {
      academicYearId: year.id,
      name: 'Demo',
      monthlyFee: 0,
      active: false,
    });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ monthlyFee: 0, active: false });
  });

  it('answers 404 when the academic year does not exist', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .post('/api/batches', { academicYearId: 'missing', name: 'Std 9', monthlyFee: 1 });
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe('YEAR_NOT_FOUND');
  });

  it.each(['Std 10 Evening', 'std 10 evening', '  STD 10 EVENING  '])(
    'rejects the duplicate name "%s" within the same year',
    async (name) => {
      const { ctx, owner, year } = await setup();
      const res = await ctx
        .http(owner.cookie)
        .post('/api/batches', { academicYearId: year.id, name, monthlyFee: 1 });
      expect(res.status).toBe(409);
      expect(res.json.error.code).toBe('BATCH_EXISTS');
      expect(res.json.error.fields.name).toBeTruthy();
      expect(ctx.db.select().from(batches).all()).toHaveLength(1);
    },
  );

  it('allows the same name in a different year', async () => {
    const { ctx, owner } = await setup();
    const next = await createYear(ctx, owner.cookie);
    const res = await ctx
      .http(owner.cookie)
      .post('/api/batches', { academicYearId: next.id, name: 'Std 10 Evening', monthlyFee: 1 });
    expect(res.status).toBe(201);
  });

  it.each([
    ['an empty name', { name: '' }, 'name'],
    ['a blank name', { name: '   ' }, 'name'],
    ['a name that is too long', { name: 'x'.repeat(61) }, 'name'],
    ['a negative fee', { monthlyFee: -1 }, 'monthlyFee'],
    ['a fractional fee', { monthlyFee: 1500.5 }, 'monthlyFee'],
    ['an absurd fee', { monthlyFee: 10_000_000_01 }, 'monthlyFee'],
    ['a fee sent as text', { monthlyFee: '1500' }, 'monthlyFee'],
    ['no academic year', { academicYearId: '' }, 'academicYearId'],
  ])('rejects %s with 422', async (_label, override, field) => {
    const { ctx, owner, year } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/batches', {
      academicYearId: year.id,
      name: 'Std 9',
      monthlyFee: 1000,
      ...override,
    });
    expect(res.status).toBe(422);
    expect(res.json.error.fields[field]).toBeTruthy();
    expect(ctx.db.select().from(batches).all()).toHaveLength(1);
  });

  it('refuses signed-out callers, staff and family', async () => {
    const { ctx, staff, student, year } = await setup();
    const body = { academicYearId: year.id, name: 'Std 9', monthlyFee: 1 };
    expect((await ctx.http().post('/api/batches', body)).status).toBe(401);
    expect((await ctx.http(staff.cookie).post('/api/batches', body)).status).toBe(403);
    expect((await ctx.http(student.family.cookie).post('/api/batches', body)).status).toBe(403);
    expect(ctx.db.select().from(batches).all()).toHaveLength(1);
  });
});

describe('PATCH /batches/:id', () => {
  it('renames and audits the before and after', async () => {
    const { ctx, owner, batch } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/batches/${batch.id}`, { name: 'Std 10 Night' });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      id: batch.id,
      name: 'Std 10 Night',
      studentCount: 1,
      active: true,
    });

    const [entry] = audits(ctx, 'batch.updated');
    expect(entry).toMatchObject({ actorId: owner.id, entityId: batch.id });
    expect(JSON.parse(entry!.details!)).toEqual({
      before: { name: 'Std 10 Evening' },
      after: { name: 'Std 10 Night' },
    });
  });

  it('changes the default fee without touching existing fee plans', async () => {
    const { ctx, owner, batch, student, year } = await setup();
    ctx.db
      .insert(feePlans)
      .values({
        id: newId(),
        studentId: student.id,
        academicYearId: year.id,
        monthlyFee: 150000,
        firstPeriod: '2026-12',
        lastPeriod: '2027-03',
      })
      .run();

    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/batches/${batch.id}`, { monthlyFee: 200000 });
    expect(res.json.monthlyFee).toBe(200000);
    expect(ctx.db.select().from(feePlans).get()!.monthlyFee).toBe(150000);
    const [entry] = audits(ctx, 'batch.updated');
    expect(entry!.summary).toContain('₹1,500');
    expect(entry!.summary).toContain('₹2,000');
  });

  it('can deactivate a batch that still has active students', async () => {
    const { ctx, owner, batch } = await setup();
    const res = await ctx.http(owner.cookie).patch(`/api/batches/${batch.id}`, { active: false });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ active: false, studentCount: 1 });
    expect(ctx.db.select().from(enrollments).get()!.status).toBe('active');
    expect(audits(ctx, 'batch.updated')[0]!.summary).toContain('deactivated');
  });

  it('does not reactivate a deactivated batch when only renaming it', async () => {
    const { ctx, owner, batch } = await setup();
    const http = ctx.http(owner.cookie);
    await http.patch(`/api/batches/${batch.id}`, { active: false });
    const renamed = await http.patch(`/api/batches/${batch.id}`, { name: 'Std 10 Night' });
    expect(renamed.json.active).toBe(false);
    const repriced = await http.patch(`/api/batches/${batch.id}`, { monthlyFee: 1 });
    expect(repriced.json.active).toBe(false);

    const back = await http.patch(`/api/batches/${batch.id}`, { active: true });
    expect(back.json.active).toBe(true);
  });

  it('rejects a rename that collides with another batch, ignoring case', async () => {
    const { ctx, owner, batch } = await setup();
    const other = seedBatch(ctx, 'Std 9', 1);
    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/batches/${other.id}`, { name: 'std 10 evening' });
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe('BATCH_EXISTS');
    expect(ctx.db.select().from(batches).where(eq(batches.id, other.id)).get()!.name).toBe('Std 9');

    // Changing only the case of a batch's own name, or repeating it, is fine.
    const http = ctx.http(owner.cookie);
    expect((await http.patch(`/api/batches/${batch.id}`, { name: 'STD 10 EVENING' })).status).toBe(
      200,
    );
    expect((await http.patch(`/api/batches/${batch.id}`, { name: 'STD 10 EVENING' })).status).toBe(
      200,
    );
  });

  it('cannot move a batch to another academic year', async () => {
    const { ctx, owner, batch, year } = await setup();
    const next = await createYear(ctx, owner.cookie);
    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/batches/${batch.id}`, { academicYearId: next.id, monthlyFee: 5 });
    expect(res.status).toBe(200);
    expect(res.json.academicYearId).toBe(year.id);
  });

  it('writes nothing for an empty or unchanged patch', async () => {
    const { ctx, owner, batch } = await setup();
    const http = ctx.http(owner.cookie);
    expect((await http.patch(`/api/batches/${batch.id}`, {})).status).toBe(200);
    expect(
      (await http.patch(`/api/batches/${batch.id}`, { name: batch.name, monthlyFee: 150000 }))
        .status,
    ).toBe(200);
    expect(audits(ctx, 'batch.updated')).toHaveLength(0);
  });

  it('answers 404 for an unknown batch', async () => {
    const { ctx, owner } = await setup();
    expect((await ctx.http(owner.cookie).patch('/api/batches/nope', { name: 'X' })).status).toBe(
      404,
    );
  });

  it.each([
    ['an empty name', { name: '' }, 'name'],
    ['a negative fee', { monthlyFee: -5 }, 'monthlyFee'],
    ['a fractional fee', { monthlyFee: 0.5 }, 'monthlyFee'],
    ['active sent as text', { active: 'no' }, 'active'],
  ])('rejects %s with 422', async (_label, body, field) => {
    const { ctx, owner, batch } = await setup();
    const res = await ctx.http(owner.cookie).patch(`/api/batches/${batch.id}`, body);
    expect(res.status).toBe(422);
    expect(res.json.error.fields[field]).toBeTruthy();
    expect(audits(ctx, 'batch.updated')).toHaveLength(0);
  });

  it('refuses signed-out callers, staff and family', async () => {
    const { ctx, staff, student, batch } = await setup();
    const path = `/api/batches/${batch.id}`;
    expect((await ctx.http().patch(path, { name: 'X' })).status).toBe(401);
    expect((await ctx.http(staff.cookie).patch(path, { name: 'X' })).status).toBe(403);
    expect((await ctx.http(student.family.cookie).patch(path, { name: 'X' })).status).toBe(403);
    expect(ctx.db.select().from(batches).where(eq(batches.id, batch.id)).get()!.name).toBe(
      'Std 10 Evening',
    );
  });
});
