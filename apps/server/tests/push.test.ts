import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import webpush from 'web-push';
import { loadConfig } from '../src/config';
import { pushSubscriptions, studentAccess, users } from '../src/db/schema';
import { newId } from '../src/lib/ids';
import { noopNotifier } from '../src/lib/notifier';
import {
  createNotifier,
  type PushSender,
  type PushTarget,
  vapidFrom,
  webPushSender,
} from '../src/modules/push/notifier';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

const KEYS = { VAPID_PUBLIC_KEY: 'public-key', VAPID_PRIVATE_KEY: 'private-key' };
const MESSAGE = { title: 'Fees', body: 'Rs 1,500 received', url: '/fees', tag: 'fees' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// ------------------------------------------------------------------ helpers
const sub = (n: number | string) => ({
  endpoint: `https://push.example.com/send/${n}`,
  keys: { p256dh: `p256dh-${n}`, auth: `auth-${n}` },
});

/** Inserts a subscription row directly. */
function addSub(ctx: TestContext, userId: string, n: number | string) {
  const id = newId();
  const s = sub(n);
  ctx.db
    .insert(pushSubscriptions)
    .values({ id, userId, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth })
    .run();
  return { id, ...s };
}

const rows = (ctx: TestContext) =>
  ctx.db.select().from(pushSubscriptions).orderBy(asc(pushSubscriptions.endpoint)).all();
const endpointsOf = (ctx: TestContext, userId: string) =>
  rows(ctx)
    .filter((r) => r.userId === userId)
    .map((r) => r.endpoint)
    .sort();

/** A sender that records what it was asked to deliver; `fail` lets a test refuse chosen endpoints. */
function fakeSender(fail: (target: PushTarget) => unknown = () => undefined) {
  const sent: { target: PushTarget; payload: any }[] = [];
  const send: PushSender = async (target, payload) => {
    const problem = fail(target);
    if (problem !== undefined) throw problem;
    sent.push({ target, payload: JSON.parse(payload) });
  };
  return { send, sent, endpoints: () => sent.map((s) => s.target.endpoint).sort() };
}

const refusal = (statusCode: number) =>
  Object.assign(new Error(`status ${statusCode}`), { statusCode });

/** One owner, one staff and three families in two batches, with their sessions. */
async function setup(env: Record<string, string> = KEYS) {
  const ctx = createTestContext(env);
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx, 'Std 10');
  const a = await seedStudent(ctx, batch.id, { name: 'Aisha' });
  const b = await seedStudent(ctx, batch.id, { name: 'Bilal' });
  const c = await seedStudent(ctx, seedBatch(ctx, 'Std 9').id, { name: 'Chand' });
  const notifier = (send: PushSender) => createNotifier(ctx.db, ctx.config, send);
  return { ctx, owner, staff, a, b, c, notifier };
}

// ------------------------------------------------------------------ notifier
describe('createNotifier', () => {
  it('is the no-op notifier unless both VAPID keys are set', () => {
    const base = { NODE_ENV: 'test' };
    const ctx = createTestContext();
    const none = loadConfig(base);
    const onlyPublic = loadConfig({ ...base, VAPID_PUBLIC_KEY: 'x' });
    const onlyPrivate = loadConfig({ ...base, VAPID_PRIVATE_KEY: 'x' });
    const blank = loadConfig({ ...base, VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '' });
    const both = loadConfig({ ...base, ...KEYS });
    for (const config of [none, onlyPublic, onlyPrivate, blank]) {
      expect(createNotifier(ctx.db, config)).toBe(noopNotifier);
      expect(vapidFrom(config)).toBeNull();
    }
    expect(createNotifier(ctx.db, both)).not.toBe(noopNotifier);
    expect(vapidFrom(both)).toEqual({
      subject: 'mailto:admin@example.com',
      publicKey: 'public-key',
      privateKey: 'private-key',
    });
  });

  it('delivers one JSON payload {title, body, url, tag} per subscription of the chosen users', async () => {
    const { ctx, a, b, notifier } = await setup();
    addSub(ctx, a.family.id, 'a-phone');
    addSub(ctx, a.family.id, 'a-tablet');
    addSub(ctx, b.family.id, 'b-phone');
    const fake = fakeSender();

    await notifier(fake.send).toUsers([a.family.id], MESSAGE);

    expect(fake.endpoints()).toEqual([sub('a-phone').endpoint, sub('a-tablet').endpoint]);
    expect(fake.sent[0]!.payload).toEqual(MESSAGE);
    expect(fake.sent.find((s) => s.target.endpoint === sub('a-phone').endpoint)!.target).toEqual(
      sub('a-phone'),
    );
  });

  it('leaves out the optional fields it was not given', async () => {
    const { ctx, a, notifier } = await setup();
    addSub(ctx, a.family.id, 1);
    const fake = fakeSender();
    await notifier(fake.send).toUsers([a.family.id], { title: 'Hi', body: 'There' });
    expect(fake.sent[0]!.payload).toEqual({ title: 'Hi', body: 'There' });
  });

  it('sends to a device once however many ways the audience names it', async () => {
    const { ctx, a, b, notifier } = await setup();
    addSub(ctx, a.family.id, 'shared-family-phone');
    addSub(ctx, a.family.id, 'shared-family-tablet');
    addSub(ctx, b.family.id, 'b-phone');
    // One family login that also watches the second child.
    ctx.db.insert(studentAccess).values({ userId: a.family.id, studentId: b.id }).run();
    const dupUsers = fakeSender();
    await notifier(dupUsers.send).toUsers([a.family.id, a.family.id, b.family.id], MESSAGE);
    expect(dupUsers.endpoints()).toHaveLength(3);

    const siblings = fakeSender();
    await notifier(siblings.send).toStudentFamilies([a.id, b.id, a.id], MESSAGE);
    expect(siblings.endpoints()).toEqual([
      sub('b-phone').endpoint,
      sub('shared-family-phone').endpoint,
      sub('shared-family-tablet').endpoint,
    ]);
  });

  it('reaches only the families of the given students', async () => {
    const { ctx, a, b, c, notifier } = await setup();
    for (const s of [a, b, c]) addSub(ctx, s.family.id, s.name);
    const fake = fakeSender();
    await notifier(fake.send).toStudentFamilies([a.id, c.id], MESSAGE);
    expect(fake.endpoints()).toEqual([sub('Aisha').endpoint, sub('Chand').endpoint]);
  });

  it('reaches every active user holding one of the roles', async () => {
    const { ctx, owner, staff, a, c, notifier } = await setup();
    addSub(ctx, owner.id, 'owner');
    addSub(ctx, staff.id, 'staff');
    addSub(ctx, a.family.id, 'family-a');
    addSub(ctx, c.family.id, 'family-c');

    const families = fakeSender();
    await notifier(families.send).toRoles(['family'], MESSAGE);
    expect(families.endpoints()).toEqual([sub('family-a').endpoint, sub('family-c').endpoint]);

    const team = fakeSender();
    await notifier(team.send).toRoles(['owner', 'staff'], MESSAGE);
    expect(team.endpoints()).toEqual([sub('owner').endpoint, sub('staff').endpoint]);
  });

  it('skips inactive users on every path', async () => {
    const { ctx, staff, a, b, notifier } = await setup();
    addSub(ctx, staff.id, 'staff');
    addSub(ctx, a.family.id, 'family-a');
    addSub(ctx, b.family.id, 'family-b');
    ctx.db.update(users).set({ active: false }).where(eq(users.id, a.family.id)).run();
    ctx.db.update(users).set({ active: false }).where(eq(users.id, staff.id)).run();

    for (const run of [
      (n: ReturnType<typeof notifier>) => n.toUsers([a.family.id, staff.id, b.family.id], MESSAGE),
      (n: ReturnType<typeof notifier>) => n.toStudentFamilies([a.id, b.id], MESSAGE),
      (n: ReturnType<typeof notifier>) => n.toRoles(['family', 'staff'], MESSAGE),
    ]) {
      const fake = fakeSender();
      await run(notifier(fake.send));
      expect(fake.endpoints()).toEqual([sub('family-b').endpoint]);
    }
    // Their subscriptions are kept: the user may be switched back on.
    expect(rows(ctx)).toHaveLength(3);
  });

  it('does nothing for an empty audience or an audience without devices', async () => {
    const { a, notifier } = await setup();
    const fake = fakeSender();
    const n = notifier(fake.send);
    await n.toUsers([], MESSAGE);
    await n.toStudentFamilies([], MESSAGE);
    await n.toRoles([], MESSAGE);
    await n.toUsers([a.family.id], MESSAGE); // has no subscription
    expect(fake.sent).toHaveLength(0);
  });

  it('records lastOkAt on success', async () => {
    const { ctx, a, b, notifier } = await setup();
    addSub(ctx, a.family.id, 'ok');
    addSub(ctx, b.family.id, 'not-addressed');
    await notifier(fakeSender().send).toUsers([a.family.id], MESSAGE);
    const byEndpoint = Object.fromEntries(rows(ctx).map((r) => [r.endpoint, r.lastOkAt]));
    expect(byEndpoint[sub('ok').endpoint]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(byEndpoint[sub('not-addressed').endpoint]).toBeNull();
  });

  it.each([404, 410])(
    'deletes the subscription the push service reports gone (%i)',
    async (code) => {
      const { ctx, a, notifier } = await setup();
      addSub(ctx, a.family.id, 'gone');
      addSub(ctx, a.family.id, 'alive');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fake = fakeSender((t) =>
        t.endpoint === sub('gone').endpoint ? refusal(code) : undefined,
      );

      await notifier(fake.send).toUsers([a.family.id], MESSAGE);

      expect(rows(ctx).map((r) => r.endpoint)).toEqual([sub('alive').endpoint]);
      expect(rows(ctx)[0]!.lastOkAt).not.toBeNull();
      expect(error).not.toHaveBeenCalled(); // a dead device is routine, not an error
    },
  );

  it('keeps the subscription and logs one JSON line, without secrets, on any other failure', async () => {
    const { ctx, a, notifier } = await setup();
    const kept = addSub(ctx, a.family.id, 'flaky');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = fakeSender(() => refusal(500));

    await expect(notifier(fake.send).toUsers([a.family.id], MESSAGE)).resolves.toBeUndefined();

    expect(rows(ctx)).toHaveLength(1);
    expect(rows(ctx)[0]!.lastOkAt).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    const line = String(error.mock.calls[0]![0]);
    expect(JSON.parse(line)).toEqual({
      level: 'error',
      msg: 'push send failed',
      subscriptionId: kept.id,
      status: 500,
      error: 'status 500',
    });
    expect(line).not.toContain(kept.endpoint);
    expect(line).not.toContain('p256dh');
    expect(line).not.toContain('auth-');
  });

  it('never throws or rejects, whatever the sender does', async () => {
    const { ctx, a, b, notifier } = await setup();
    addSub(ctx, a.family.id, 1);
    addSub(ctx, a.family.id, 2);
    addSub(ctx, a.family.id, 3);
    addSub(ctx, b.family.id, 4);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const attempts = ['a string', null, new Error('network down'), 42];
    let i = 0;
    const hostile: PushSender = () => {
      const what = attempts[i++ % attempts.length];
      if (i === 1) throw what; // throws before returning a promise
      return Promise.reject(what);
    };
    const n = notifier(hostile);
    await expect(n.toUsers([a.family.id, b.family.id], MESSAGE)).resolves.toBeUndefined();
    await expect(n.toStudentFamilies([a.id], MESSAGE)).resolves.toBeUndefined();
    await expect(n.toRoles(['family'], MESSAGE)).resolves.toBeUndefined();
    expect(rows(ctx)).toHaveLength(4);
  });

  it('never rejects even when the database is unavailable', async () => {
    const { ctx, a, notifier } = await setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const n = notifier(fakeSender().send);
    ctx.sqlite.close();
    await expect(n.toUsers([a.family.id], MESSAGE)).resolves.toBeUndefined();
    await expect(n.toStudentFamilies([a.id], MESSAGE)).resolves.toBeUndefined();
    await expect(n.toRoles(['family'], MESSAGE)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(error.mock.calls[0]![0])).msg).toBe('push fan-out failed');
  });

  it('has at most 10 sends in flight and still delivers them all', async () => {
    const { ctx, a, notifier } = await setup();
    for (let n = 0; n < 35; n++) addSub(ctx, a.family.id, n);
    let inFlight = 0;
    let peak = 0;
    let delivered = 0;
    const slow: PushSender = async () => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
      delivered++;
    };
    await notifier(slow).toUsers([a.family.id], MESSAGE);
    expect(delivered).toBe(35);
    expect(peak).toBe(10);
  });

  it('gives up on a send that never answers, keeps the subscription and carries on', async () => {
    vi.useFakeTimers();
    const { ctx, a, notifier } = await setup();
    addSub(ctx, a.family.id, 'hangs');
    addSub(ctx, a.family.id, 'fine');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const delivered: string[] = [];
    const send: PushSender = (target) => {
      if (target.endpoint === sub('hangs').endpoint) return new Promise(() => {});
      delivered.push(target.endpoint);
      return Promise.resolve();
    };

    const done = notifier(send).toUsers([a.family.id], MESSAGE);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(done).resolves.toBeUndefined();

    expect(delivered).toEqual([sub('fine').endpoint]);
    expect(rows(ctx)).toHaveLength(2);
    expect(JSON.parse(String(error.mock.calls[0]![0]))).toMatchObject({
      msg: 'push send failed',
      error: 'push send timed out',
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('real sender', () => {
  it('hands web-push the subscription, payload, VAPID details, a 24h TTL and a timeout', async () => {
    const send = vi
      .spyOn(webpush, 'sendNotification')
      .mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    const vapid = { subject: 'mailto:owner@example.com', publicKey: 'pub', privateKey: 'priv' };

    await webPushSender(vapid)(sub(1), '{"title":"x"}');

    expect(send).toHaveBeenCalledWith(sub(1), '{"title":"x"}', {
      vapidDetails: vapid,
      TTL: 86_400,
      timeout: 10_000,
    });
  });

  it('is what createNotifier uses when no sender is injected, and a 410 from it cleans up', async () => {
    const { ctx, a } = await setup({ ...KEYS, VAPID_SUBJECT: 'https://iqra.example.com' });
    addSub(ctx, a.family.id, 'gone');
    addSub(ctx, a.family.id, 'alive');
    const send = vi.spyOn(webpush, 'sendNotification').mockImplementation(async (target) => {
      if (target.endpoint === sub('gone').endpoint) {
        throw new webpush.WebPushError('gone', 410, {}, '', target.endpoint);
      }
      return { statusCode: 201, body: '', headers: {} };
    });

    await createNotifier(ctx.db, ctx.config).toUsers([a.family.id], MESSAGE);

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]![2]).toMatchObject({
      vapidDetails: {
        subject: 'https://iqra.example.com',
        publicKey: 'public-key',
        privateKey: 'private-key',
      },
    });
    expect(rows(ctx).map((r) => r.endpoint)).toEqual([sub('alive').endpoint]);
  });
});

// ------------------------------------------------------------------ routes
describe('GET /push/config', () => {
  it('gives every signed-in role the public key, and never the private one', async () => {
    const { ctx, owner, staff, a } = await setup();
    for (const who of [owner, staff, a.family]) {
      const res = await ctx.http(who.cookie).get('/api/push/config');
      expect(res.status).toBe(200);
      expect(res.json).toEqual({ publicKey: 'public-key' });
    }
  });

  it('gives null when push is not configured, or only half configured', async () => {
    const halves: Record<string, string>[] = [
      {},
      { VAPID_PUBLIC_KEY: 'x' },
      { VAPID_PRIVATE_KEY: 'x' },
    ];
    for (const env of halves) {
      const { ctx, a } = await setup(env);
      expect((await ctx.http(a.family.cookie).get('/api/push/config')).json).toEqual({
        publicKey: null,
      });
    }
  });

  it('answers 401 signed out', async () => {
    const { ctx } = await setup();
    expect((await ctx.http().get('/api/push/config')).status).toBe(401);
  });

  it('holds back users who still have a temporary password', async () => {
    const { ctx, a } = await setup();
    ctx.db.update(users).set({ mustChangePassword: true }).where(eq(users.id, a.family.id)).run();
    const res = await ctx.http(a.family.cookie).get('/api/push/config');
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});

describe('POST /push/subscribe', () => {
  it('stores the subscription for the caller, whatever their role', async () => {
    const { ctx, owner, staff, a } = await setup();
    for (const [n, who] of [owner, staff, a.family].entries()) {
      const res = await ctx.http(who.cookie).post('/api/push/subscribe', sub(n));
      expect(res.status).toBe(200);
      expect(res.json).toEqual({ ok: true });
      expect(rows(ctx).find((r) => r.endpoint === sub(n).endpoint)).toMatchObject({
        userId: who.id,
        p256dh: sub(n).keys.p256dh,
        auth: sub(n).keys.auth,
        lastOkAt: null,
      });
    }
    expect(rows(ctx)).toHaveLength(3);
  });

  it('is idempotent and refreshes the keys of an endpoint it already knows', async () => {
    const { ctx, a } = await setup();
    const http = ctx.http(a.family.cookie);
    await http.post('/api/push/subscribe', sub(1));
    const first = rows(ctx)[0]!;
    await http.post('/api/push/subscribe', {
      endpoint: sub(1).endpoint,
      keys: { p256dh: 'rotated-p256dh', auth: 'rotated-auth' },
    });
    expect(rows(ctx)).toHaveLength(1);
    expect(rows(ctx)[0]).toMatchObject({
      id: first.id,
      userId: a.family.id,
      p256dh: 'rotated-p256dh',
      auth: 'rotated-auth',
    });
  });

  it('moves an endpoint to whoever registers it last, as on a shared phone', async () => {
    const { ctx, a, b } = await setup();
    await ctx.http(a.family.cookie).post('/api/push/subscribe', sub('phone'));
    await ctx.http(a.family.cookie).post('/api/push/subscribe', sub('a-only'));
    ctx.db
      .update(pushSubscriptions)
      .set({ lastOkAt: '2026-12-01T00:00:00.000Z' })
      .where(eq(pushSubscriptions.endpoint, sub('phone').endpoint))
      .run();

    const res = await ctx.http(b.family.cookie).post('/api/push/subscribe', sub('phone'));
    expect(res.status).toBe(200);

    expect(rows(ctx)).toHaveLength(2);
    expect(endpointsOf(ctx, b.family.id)).toEqual([sub('phone').endpoint]);
    expect(endpointsOf(ctx, a.family.id)).toEqual([sub('a-only').endpoint]);
    expect(rows(ctx).find((r) => r.endpoint === sub('phone').endpoint)!.lastOkAt).toBeNull();

    // And the previous owner no longer receives anything on it.
    const fake = fakeSender();
    await createNotifier(ctx.db, ctx.config, fake.send).toUsers([a.family.id], MESSAGE);
    expect(fake.endpoints()).toEqual([sub('a-only').endpoint]);
  });

  it('keeps at most 10 per user by dropping the oldest, and never touches other users', async () => {
    const { ctx, a, b } = await setup();
    await ctx.http(b.family.cookie).post('/api/push/subscribe', sub('b-1'));
    const http = ctx.http(a.family.cookie);
    for (let n = 1; n <= 12; n++) {
      ctx.setNow(new Date(Date.UTC(2026, 11, 14, 7, n)).toISOString());
      expect((await http.post('/api/push/subscribe', sub(n))).status).toBe(200);
      expect(endpointsOf(ctx, a.family.id).length).toBeLessThanOrEqual(10);
    }
    const expected = Array.from({ length: 10 }, (_, i) => sub(i + 3).endpoint).sort();
    expect(endpointsOf(ctx, a.family.id)).toEqual(expected);
    expect(endpointsOf(ctx, b.family.id)).toEqual([sub('b-1').endpoint]);
  });

  it('does not count the endpoint being re-registered against the cap, and counts it as newest', async () => {
    const { ctx, a } = await setup();
    const http = ctx.http(a.family.cookie);
    for (let n = 1; n <= 10; n++) {
      ctx.setNow(new Date(Date.UTC(2026, 11, 14, 7, n)).toISOString());
      await http.post('/api/push/subscribe', sub(n));
    }
    // Re-registering a device already on the list removes nobody, wherever it sits in the order.
    ctx.setNow(new Date(Date.UTC(2026, 11, 14, 7, 30)).toISOString());
    await http.post('/api/push/subscribe', sub(5));
    expect(endpointsOf(ctx, a.family.id)).toHaveLength(10);
    expect(endpointsOf(ctx, a.family.id)).toContain(sub(1).endpoint);
    // Re-registering the oldest makes it the newest, so the next new device pushes out #2, not #1.
    ctx.setNow(new Date(Date.UTC(2026, 11, 14, 8, 0)).toISOString());
    await http.post('/api/push/subscribe', sub(1));
    expect(endpointsOf(ctx, a.family.id)).toHaveLength(10);
    ctx.setNow(new Date(Date.UTC(2026, 11, 14, 8, 1)).toISOString());
    await http.post('/api/push/subscribe', sub(11));
    const left = endpointsOf(ctx, a.family.id);
    expect(left).toHaveLength(10);
    expect(left).toContain(sub(1).endpoint);
    expect(left).not.toContain(sub(2).endpoint);
  });

  it('rejects a malformed subscription with 422 and stores nothing', async () => {
    const { ctx, a } = await setup();
    const http = ctx.http(a.family.cookie);
    const long = `https://push.example.com/${'x'.repeat(600)}`;
    const bad = [
      {},
      { endpoint: 'not a url', keys: sub(1).keys },
      { endpoint: long, keys: sub(1).keys },
      { endpoint: sub(1).endpoint },
      { endpoint: sub(1).endpoint, keys: { p256dh: '', auth: 'x' } },
      { endpoint: sub(1).endpoint, keys: { p256dh: 'x' } },
      { endpoint: sub(1).endpoint, keys: { p256dh: 'x'.repeat(201), auth: 'x' } },
    ];
    for (const body of bad) {
      const res = await http.post('/api/push/subscribe', body);
      expect(res.status).toBe(422);
      expect(res.json.error.code).toBe('VALIDATION');
    }
    expect(rows(ctx)).toHaveLength(0);
  });

  it('answers 401 signed out', async () => {
    const { ctx } = await setup();
    expect((await ctx.http().post('/api/push/subscribe', sub(1))).status).toBe(401);
    expect(rows(ctx)).toHaveLength(0);
  });
});

describe('POST /push/unsubscribe', () => {
  it('removes the caller’s own subscription only', async () => {
    const { ctx, a, b } = await setup();
    addSub(ctx, a.family.id, 'mine');
    addSub(ctx, a.family.id, 'mine-too');
    addSub(ctx, b.family.id, 'theirs');

    const res = await ctx.http(a.family.cookie).post('/api/push/unsubscribe', {
      endpoint: sub('mine').endpoint,
    });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true });
    expect(endpointsOf(ctx, a.family.id)).toEqual([sub('mine-too').endpoint]);
    expect(endpointsOf(ctx, b.family.id)).toEqual([sub('theirs').endpoint]);
  });

  it('cannot remove someone else’s subscription, and does not say whether it exists', async () => {
    const { ctx, owner, a, b } = await setup();
    addSub(ctx, b.family.id, 'theirs');
    const mine = await ctx
      .http(a.family.cookie)
      .post('/api/push/unsubscribe', { endpoint: sub('theirs').endpoint });
    const missing = await ctx
      .http(a.family.cookie)
      .post('/api/push/unsubscribe', { endpoint: sub('never-existed').endpoint });
    const asOwner = await ctx
      .http(owner.cookie)
      .post('/api/push/unsubscribe', { endpoint: sub('theirs').endpoint });
    for (const res of [mine, missing, asOwner]) {
      expect(res.status).toBe(200);
      expect(res.json).toEqual({ ok: true });
    }
    expect(endpointsOf(ctx, b.family.id)).toEqual([sub('theirs').endpoint]);
  });

  it('validates the body and requires a session', async () => {
    const { ctx, a } = await setup();
    addSub(ctx, a.family.id, 'mine');
    const http = ctx.http(a.family.cookie);
    expect((await http.post('/api/push/unsubscribe', {})).status).toBe(422);
    expect((await http.post('/api/push/unsubscribe', { endpoint: 'nope' })).status).toBe(422);
    expect(
      (await ctx.http().post('/api/push/unsubscribe', { endpoint: sub('mine').endpoint })).status,
    ).toBe(401);
    expect(rows(ctx)).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ the real CLI process
describe('cli vapid', () => {
  const serverDir = fileURLToPath(new URL('..', import.meta.url));
  const run = (databasePath: string) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      execFile(
        process.execPath,
        ['--import', 'tsx', 'src/cli.ts', 'vapid'],
        { cwd: serverDir, env: { ...process.env, DATABASE_PATH: databasePath } },
        (err, stdout, stderr) =>
          resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stdout, stderr }),
      );
    });

  it('prints a fresh, working key pair as ready-to-paste environment lines', {
    timeout: 180_000,
  }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'iqra-vapid-'));
    try {
      const [first, second] = await Promise.all([
        run(join(dir, 'one', 'iqra.db')),
        run(join(dir, 'two', 'iqra.db')),
      ]);
      const parse = (stdout: string) =>
        Object.fromEntries(
          stdout
            .trim()
            .split(/\r?\n/)
            .map((line) => line.split('=')),
        );
      for (const result of [first, second]) {
        expect(result.code).toBe(0);
        const env = parse(result.stdout);
        expect(Object.keys(env)).toEqual(['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']);
        expect(Buffer.from(env.VAPID_PUBLIC_KEY, 'base64url')).toHaveLength(65);
        expect(Buffer.from(env.VAPID_PRIVATE_KEY, 'base64url')).toHaveLength(32);
        // The server accepts them as configuration and web-push accepts them for signing.
        const config = loadConfig({ NODE_ENV: 'test', ...env });
        expect(vapidFrom(config)).not.toBeNull();
        expect(() =>
          webpush.getVapidHeaders(
            'https://push.example.com',
            'mailto:owner@example.com',
            env.VAPID_PUBLIC_KEY,
            env.VAPID_PRIVATE_KEY,
            'aes128gcm',
          ),
        ).not.toThrow();
      }
      expect(parse(first.stdout).VAPID_PRIVATE_KEY).not.toBe(
        parse(second.stdout).VAPID_PRIVATE_KEY,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
