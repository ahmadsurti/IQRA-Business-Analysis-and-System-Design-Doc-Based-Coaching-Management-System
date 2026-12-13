import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { auditLog, enrollments, notices, studentAccess } from '../src/db/schema';
import { createNotifier } from '../src/modules/push/notifier';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent, seedUser } from './seed';

const NOW = '2026-12-14T06:30:00Z'; // Monday 14 Dec 2026, 12:00 IST
const minutesAfter = (n: number) => new Date(Date.parse(NOW) + n * 60_000).toISOString();

async function setup() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const evening = seedBatch(ctx, 'Std 10 Evening');
  const morning = seedBatch(ctx, 'Std 9 Morning');
  const eveningStudent = await seedStudent(ctx, evening.id, { name: 'Evening Kid' });
  const morningStudent = await seedStudent(ctx, morning.id, { name: 'Morning Kid' });
  return { ctx, owner, staff, evening, morning, eveningStudent, morningStudent };
}

const post = (ctx: TestContext, cookie: string, body: Record<string, unknown>) =>
  ctx.http(cookie).post('/api/notices', {
    title: 'Notice',
    body: 'Something to read',
    audience: 'all',
    ...body,
  });

const titles = async (ctx: TestContext, cookie: string) =>
  (await ctx.http(cookie).get('/api/notices')).json.items.map((n: { title: string }) => n.title);

const auditRows = (ctx: TestContext, action: string) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, action)).all();

describe('notices: visibility', () => {
  it('shows a family only all-audience notices and those of their own active batches', async () => {
    const { ctx, owner, evening, morning, eveningStudent, morningStudent } = await setup();
    await post(ctx, owner.cookie, { title: 'For everyone' });
    await post(ctx, owner.cookie, {
      title: 'Evening only',
      audience: 'batch',
      batchId: evening.id,
    });
    await post(ctx, owner.cookie, {
      title: 'Morning only',
      audience: 'batch',
      batchId: morning.id,
    });

    expect(await titles(ctx, eveningStudent.family.cookie)).toEqual(
      expect.arrayContaining(['For everyone', 'Evening only']),
    );
    expect(await titles(ctx, eveningStudent.family.cookie)).toHaveLength(2);
    expect(await titles(ctx, morningStudent.family.cookie)).toEqual(
      expect.arrayContaining(['For everyone', 'Morning only']),
    );
    expect(await titles(ctx, morningStudent.family.cookie)).toHaveLength(2);
  });

  it('unions the batches of every child a family login is linked to', async () => {
    const { ctx, owner, evening, morning, eveningStudent, morningStudent } = await setup();
    ctx.db
      .insert(studentAccess)
      .values({ userId: eveningStudent.family.id, studentId: morningStudent.id })
      .run();
    await post(ctx, owner.cookie, { title: 'Evening', audience: 'batch', batchId: evening.id });
    await post(ctx, owner.cookie, { title: 'Morning', audience: 'batch', batchId: morning.id });
    expect((await titles(ctx, eveningStudent.family.cookie)).sort()).toEqual([
      'Evening',
      'Morning',
    ]);
    // The other family still sees only their own child's batch.
    expect(await titles(ctx, morningStudent.family.cookie)).toEqual(['Morning']);
  });

  it('shows a family login with no linked child only the all-audience notices', async () => {
    const { ctx, owner, evening } = await setup();
    const lonely = await seedUser(ctx, 'family', '9111111111');
    await post(ctx, owner.cookie, { title: 'For everyone' });
    await post(ctx, owner.cookie, {
      title: 'Evening only',
      audience: 'batch',
      batchId: evening.id,
    });
    expect(await titles(ctx, lonely.cookie)).toEqual(['For everyone']);
  });

  it('hides batch notices once the child is no longer actively enrolled, but keeps all-notices', async () => {
    const { ctx, owner, evening, eveningStudent } = await setup();
    await post(ctx, owner.cookie, { title: 'For everyone' });
    await post(ctx, owner.cookie, {
      title: 'Evening only',
      audience: 'batch',
      batchId: evening.id,
    });
    for (const status of ['withdrawn', 'completed'] as const) {
      ctx.db
        .update(enrollments)
        .set({ status })
        .where(eq(enrollments.studentId, eveningStudent.id))
        .run();
      expect(await titles(ctx, eveningStudent.family.cookie)).toEqual(['For everyone']);
    }
  });

  it('never shows a family an expired notice, but flags it for owner and staff', async () => {
    const { ctx, owner, staff, eveningStudent } = await setup();
    await post(ctx, owner.cookie, { title: 'Evergreen' });
    await post(ctx, owner.cookie, { title: 'Ended yesterday', expiresOn: '2026-12-13' });
    await post(ctx, owner.cookie, { title: 'Ends today', expiresOn: '2026-12-14' });

    expect((await titles(ctx, eveningStudent.family.cookie)).sort()).toEqual([
      'Ends today',
      'Evergreen',
    ]);
    for (const account of [owner, staff]) {
      const { items } = (await ctx.http(account.cookie).get('/api/notices')).json;
      const expired = Object.fromEntries(items.map((n: any) => [n.title, n.expired]));
      expect(expired).toEqual({ Evergreen: false, 'Ended yesterday': true, 'Ends today': false });
    }

    // A notice is live through its last day and expires at the start of the next (IST).
    ctx.setNow('2026-12-14T18:30:00Z'); // 00:00 IST on the 15th
    expect(await titles(ctx, eveningStudent.family.cookie)).toEqual(['Evergreen']);
    const { items } = (await ctx.http(owner.cookie).get('/api/notices')).json;
    expect(items.find((n: any) => n.title === 'Ends today').expired).toBe(true);
  });

  it('never lists a deleted notice to anyone', async () => {
    const { ctx, owner, staff, eveningStudent } = await setup();
    await post(ctx, owner.cookie, { title: 'Keep' });
    const doomed = (await post(ctx, owner.cookie, { title: 'Doomed' })).json;
    expect((await ctx.http(staff.cookie).delete(`/api/notices/${doomed.id}`)).status).toBe(200);
    for (const account of [owner, staff, eveningStudent.family]) {
      expect(await titles(ctx, account.cookie)).toEqual(['Keep']);
    }
  });

  it('orders pinned first, then newest first', async () => {
    const { ctx, owner } = await setup();
    ctx.setNow(minutesAfter(0));
    await post(ctx, owner.cookie, { title: 'Pinned old', pinned: true });
    ctx.setNow(minutesAfter(1));
    await post(ctx, owner.cookie, { title: 'Plain 1' });
    ctx.setNow(minutesAfter(2));
    await post(ctx, owner.cookie, { title: 'Pinned new', pinned: true });
    ctx.setNow(minutesAfter(3));
    await post(ctx, owner.cookie, { title: 'Plain 2' });

    expect(await titles(ctx, owner.cookie)).toEqual([
      'Pinned new',
      'Pinned old',
      'Plain 2',
      'Plain 1',
    ]);
  });

  it('breaks ties between notices created at the same instant by insertion order', async () => {
    const { ctx, owner } = await setup();
    for (const title of ['first', 'second', 'third']) await post(ctx, owner.cookie, { title });
    expect(await titles(ctx, owner.cookie)).toEqual(['third', 'second', 'first']);
  });

  it('returns the Notice shape with the batch and author names joined', async () => {
    const { ctx, owner, staff, evening } = await setup();
    const created = await post(ctx, staff.cookie, {
      title: 'Test on Friday',
      body: 'Chapters 1 to 3',
      audience: 'batch',
      batchId: evening.id,
      pinned: true,
      expiresOn: '2026-12-18',
    });
    expect(created.status).toBe(201);
    const expected = {
      id: expect.any(String),
      title: 'Test on Friday',
      body: 'Chapters 1 to 3',
      audience: 'batch',
      batchId: evening.id,
      batchName: 'Std 10 Evening',
      pinned: true,
      expiresOn: '2026-12-18',
      expired: false,
      createdAt: NOW.replace('Z', '.000Z'),
      createdByName: 'Sam Staff',
    };
    expect(created.json).toEqual(expected);
    expect((await ctx.http(owner.cookie).get('/api/notices')).json).toEqual({ items: [expected] });

    const general = await post(ctx, owner.cookie, { title: 'General' });
    expect(general.json).toMatchObject({
      audience: 'all',
      batchId: null,
      batchName: null,
      pinned: false,
      expiresOn: null,
      createdByName: 'Olivia Owner',
    });
  });
});

describe('notices: authorization', () => {
  it('lets owner and staff post and delete, and refuses a family with 403', async () => {
    const { ctx, owner, staff, eveningStudent } = await setup();
    expect((await post(ctx, owner.cookie, { title: 'By owner' })).status).toBe(201);
    expect((await post(ctx, staff.cookie, { title: 'By staff' })).status).toBe(201);

    const family = ctx.http(eveningStudent.family.cookie);
    const refused = await post(ctx, eveningStudent.family.cookie, { title: 'Sneaky' });
    expect(refused.status).toBe(403);
    expect(refused.json.error.code).toBe('FORBIDDEN');
    const target = ctx.db.select().from(notices).all()[0]!;
    expect((await family.delete(`/api/notices/${target.id}`)).status).toBe(403);
    expect(
      ctx.db.select().from(notices).where(eq(notices.id, target.id)).get()!.deletedAt,
    ).toBeNull();
    expect(ctx.db.select().from(notices).all()).toHaveLength(2);
  });

  it('answers 401 to every route when signed out', async () => {
    const { ctx } = await setup();
    const http = ctx.http();
    expect((await http.get('/api/notices')).status).toBe(401);
    expect(
      (await http.post('/api/notices', { title: 'x', body: 'yy', audience: 'all' })).status,
    ).toBe(401);
    expect((await http.delete('/api/notices/anything')).status).toBe(401);
  });
});

describe('notices: creating', () => {
  it('validates the body, and requires a batch for a batch notice', async () => {
    const { ctx, owner, evening } = await setup();
    const bad = await ctx.http(owner.cookie).post('/api/notices', {
      title: 'x',
      body: '',
      audience: 'batch',
    });
    expect(bad.status).toBe(422);
    expect(bad.json.error.fields).toMatchObject({
      title: expect.any(String),
      body: expect.any(String),
      batchId: 'Choose a batch',
    });
    const badDate = await post(ctx, owner.cookie, { expiresOn: '2026-02-30' });
    expect(badDate.status).toBe(422);
    const long = await post(ctx, owner.cookie, { title: 'x'.repeat(101) });
    expect(long.status).toBe(422);
    expect((await post(ctx, owner.cookie, { title: 'x'.repeat(100) })).status).toBe(201);
    expect((await post(ctx, owner.cookie, { audience: 'batch', batchId: evening.id })).status).toBe(
      201,
    );
  });

  it('rejects a batch that does not exist and stores nothing', async () => {
    const { ctx, owner } = await setup();
    const res = await post(ctx, owner.cookie, { audience: 'batch', batchId: 'no-such-batch' });
    expect(res.status).toBe(422);
    expect(res.json.error).toMatchObject({
      code: 'VALIDATION',
      fields: { batchId: 'Choose a valid batch' },
    });
    expect(ctx.db.select().from(notices).all()).toHaveLength(0);
    expect(auditRows(ctx, 'notice.created')).toHaveLength(0);
    expect(ctx.pushes).toHaveLength(0);
  });

  it('ignores a batch sent along with an all-audience notice', async () => {
    const { ctx, owner, evening } = await setup();
    const res = await post(ctx, owner.cookie, { audience: 'all', batchId: evening.id });
    expect(res.json).toMatchObject({ audience: 'all', batchId: null, batchName: null });
    expect(ctx.pushes[0]!.kind).toBe('roles');
  });

  it('treats a blank expiry as none', async () => {
    const { ctx, owner } = await setup();
    const res = await post(ctx, owner.cookie, { expiresOn: '' });
    expect(res.json).toMatchObject({ expiresOn: null, expired: false });
  });
});

describe('notices: push', () => {
  it('pushes an all-audience notice to the family role with a trimmed message', async () => {
    const { ctx, owner } = await setup();
    await post(ctx, owner.cookie, {
      title: 'T'.repeat(80),
      body: 'B'.repeat(300),
      audience: 'all',
    });
    expect(ctx.pushes).toEqual([
      {
        kind: 'roles',
        targets: ['family'],
        message: { title: 'T'.repeat(60), body: 'B'.repeat(120), url: '/notices' },
      },
    ]);
  });

  it('keeps short text as it is and never cuts an emoji in half', async () => {
    const { ctx, owner } = await setup();
    await post(ctx, owner.cookie, { title: 'Holiday', body: 'School is closed' });
    expect(ctx.pushes[0]!.message).toEqual({
      title: 'Holiday',
      body: 'School is closed',
      url: '/notices',
    });
    await post(ctx, owner.cookie, {
      title: `${'a'.repeat(59)}😀😀`,
      body: `${'b'.repeat(119)}🎉🎉`,
    });
    expect(ctx.pushes[1]!.message).toMatchObject({
      title: `${'a'.repeat(59)}😀`,
      body: `${'b'.repeat(119)}🎉`,
    });
  });

  it('pushes a batch notice to the families of actively enrolled students of that batch only', async () => {
    const { ctx, owner, evening, eveningStudent, morningStudent } = await setup();
    const second = await seedStudent(ctx, evening.id, { name: 'Second Evening Kid' });
    const left = await seedStudent(ctx, evening.id, { name: 'Left Kid' });
    ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, left.id))
      .run();

    await post(ctx, owner.cookie, {
      title: 'Evening test',
      audience: 'batch',
      batchId: evening.id,
    });

    expect(ctx.pushes).toHaveLength(1);
    const [push] = ctx.pushes;
    expect(push!.kind).toBe('studentFamilies');
    expect([...push!.targets].sort()).toEqual([eveningStudent.id, second.id].sort());
    expect(push!.targets).not.toContain(morningStudent.id);
    expect(push!.targets).not.toContain(left.id);
    expect(push!.message.url).toBe('/notices');
  });

  it('does not push a notice that is already expired, since no family could open it', async () => {
    const { ctx, owner } = await setup();
    const res = await post(ctx, owner.cookie, { expiresOn: '2026-12-13' });
    expect(res.status).toBe(201);
    expect(ctx.pushes).toHaveLength(0);
    await post(ctx, owner.cookie, { expiresOn: '2026-12-14' });
    expect(ctx.pushes).toHaveLength(1);
  });

  it('reaches each enrolled family device exactly once through the real notifier', async () => {
    const { ctx, owner, evening, eveningStudent, morningStudent } = await setup();
    const sibling = await seedStudent(ctx, evening.id, { name: 'Sibling' });
    // The first family login also watches the sibling: one login, two enrolled children.
    ctx.db
      .insert(studentAccess)
      .values({ userId: eveningStudent.family.id, studentId: sibling.id })
      .run();
    for (const [n, who] of [
      eveningStudent.family,
      sibling.family,
      morningStudent.family,
    ].entries()) {
      const device = {
        endpoint: `https://push.example.com/send/${n}`,
        keys: { p256dh: 'k', auth: 'a' },
      };
      expect((await ctx.http(who.cookie).post('/api/push/subscribe', device)).status).toBe(200);
    }

    const delivered: { endpoint: string; payload: any }[] = [];
    const config = loadConfig({
      NODE_ENV: 'test',
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
    });
    const send = async (target: { endpoint: string }, payload: string) => {
      delivered.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
    };
    // The route does not wait for push; keep the promise so the test can.
    const real = createNotifier(ctx.db, config, send);
    const pending: Promise<void>[] = [];
    const notifier = {
      ...real,
      toStudentFamilies: (...args: Parameters<typeof real.toStudentFamilies>) => {
        const done = real.toStudentFamilies(...args);
        pending.push(done);
        return done;
      },
    };
    const app = createApp({ db: ctx.db, sqlite: ctx.sqlite, config, notifier, now: ctx.now });

    const res = await app.request('/api/notices', {
      method: 'POST',
      headers: { cookie: owner.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Evening test',
        body: 'Bring a calculator',
        audience: 'batch',
        batchId: evening.id,
      }),
    });
    expect(res.status).toBe(201);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(delivered.map((d) => d.endpoint).sort()).toEqual([
      'https://push.example.com/send/0',
      'https://push.example.com/send/1',
    ]);
    expect(delivered[0]!.payload).toEqual({
      title: 'Evening test',
      body: 'Bring a calculator',
      url: '/notices',
    });
  });

  it('does not push when the request is refused', async () => {
    const { ctx, eveningStudent } = await setup();
    await post(ctx, eveningStudent.family.cookie, { title: 'Sneaky' });
    await ctx.http().post('/api/notices', { title: 'Anon', body: 'xx', audience: 'all' });
    expect(ctx.pushes).toHaveLength(0);
  });
});

describe('notices: deleting', () => {
  it('soft-deletes: the row stays with deletedAt set, and the audit trail records both events', async () => {
    const { ctx, owner, staff } = await setup();
    const created = (await post(ctx, owner.cookie, { title: 'Parent-teacher meeting' })).json;

    const res = await ctx.http(staff.cookie).delete(`/api/notices/${created.id}`);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true });

    const row = ctx.db.select().from(notices).where(eq(notices.id, created.id)).get()!;
    expect(row.deletedAt).toBe(NOW.replace('Z', '.000Z'));
    expect(row.title).toBe('Parent-teacher meeting');

    const [made] = auditRows(ctx, 'notice.created');
    expect(made).toMatchObject({
      entity: 'notice',
      entityId: created.id,
      actorId: owner.id,
      actorName: 'Olivia Owner',
    });
    expect(made!.summary).toContain('Parent-teacher meeting');
    expect(made!.summary).toContain('all families');
    const [removed] = auditRows(ctx, 'notice.deleted');
    expect(removed).toMatchObject({
      entity: 'notice',
      entityId: created.id,
      actorId: staff.id,
      actorName: 'Sam Staff',
    });
    expect(removed!.summary).toContain('Parent-teacher meeting');
  });

  it('names the batch in the audit summary of a batch notice', async () => {
    const { ctx, owner, evening } = await setup();
    await post(ctx, owner.cookie, { audience: 'batch', batchId: evening.id });
    expect(auditRows(ctx, 'notice.created')[0]!.summary).toContain('batch Std 10 Evening');
  });

  it('answers 404 for an unknown or already-deleted notice and audits nothing extra', async () => {
    const { ctx, owner } = await setup();
    const created = (await post(ctx, owner.cookie, {})).json;
    const http = ctx.http(owner.cookie);
    expect((await http.delete('/api/notices/nope')).status).toBe(404);
    expect((await http.delete(`/api/notices/${created.id}`)).status).toBe(200);
    expect((await http.delete(`/api/notices/${created.id}`)).status).toBe(404);
    expect(auditRows(ctx, 'notice.deleted')).toHaveLength(1);
  });

  it('keeps the original deletion time when deleted twice', async () => {
    const { ctx, owner } = await setup();
    const created = (await post(ctx, owner.cookie, {})).json;
    await ctx.http(owner.cookie).delete(`/api/notices/${created.id}`);
    ctx.setNow(minutesAfter(60));
    await ctx.http(owner.cookie).delete(`/api/notices/${created.id}`);
    const row = ctx.db.select().from(notices).where(eq(notices.id, created.id)).get()!;
    expect(row.deletedAt).toBe(NOW.replace('Z', '.000Z'));
  });
});
