import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { auditLog, sessions, users } from '../src/db/schema';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

describe('auth', () => {
  it('logs in, returns me, and logs out', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const me = await ctx.http(owner.cookie).get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.json.user).toMatchObject({ role: 'owner', loginId: '9000000001' });
    expect(me.json.institute.name).toBe('IQRA');
    expect(me.json.students).toEqual([]);

    const out = await ctx.http(owner.cookie).post('/api/auth/logout');
    expect(out.status).toBe(200);
    expect((await ctx.http(owner.cookie).get('/api/auth/me')).status).toBe(401);
  });

  it('rejects wrong password and unknown ids with the same generic error', async () => {
    const ctx = createTestContext();
    await seedOwner(ctx);
    const bad = await ctx
      .http()
      .post('/api/auth/login', { loginId: '9000000001', password: 'nope' });
    const ghost = await ctx
      .http()
      .post('/api/auth/login', { loginId: '0000000000', password: 'nope' });
    expect(bad.status).toBe(401);
    expect(ghost.status).toBe(401);
    expect(bad.json.error.message).toBe(ghost.json.error.message);
  });

  it('is case/space-insensitive for login ids', async () => {
    const ctx = createTestContext();
    const b = seedBatch(ctx);
    const s = await seedStudent(ctx, b.id, { admissionNo: 'IQ0042' });
    const res = await ctx
      .http()
      .post('/api/auth/login', { loginId: ' iq 0042 ', password: s.family.password });
    expect(res.status).toBe(200);
  });

  it('locks an account after 5 wrong attempts, then recovers after 15 minutes', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    for (let i = 0; i < 5; i++) {
      expect(
        (await ctx.http().post('/api/auth/login', { loginId: owner.loginId, password: 'wrong' }))
          .status,
      ).toBe(401);
    }
    const locked = await ctx
      .http()
      .post('/api/auth/login', { loginId: owner.loginId, password: owner.password });
    expect(locked.status).toBe(429);
    expect(locked.json.error.code).toBe('ACCOUNT_LOCKED');
    ctx.setNow('2026-12-14T07:00:00Z'); // +30 min
    expect(
      (
        await ctx
          .http()
          .post('/api/auth/login', { loginId: owner.loginId, password: owner.password })
      ).status,
    ).toBe(200);
  });

  it('does not allow inactive users to sign in and drops their existing sessions', async () => {
    const ctx = createTestContext();
    const staff = await seedStaff(ctx);
    ctx.db.update(users).set({ active: false }).where(eq(users.id, staff.id)).run();
    expect((await ctx.http(staff.cookie).get('/api/auth/me')).status).toBe(401);
    expect(
      (
        await ctx
          .http()
          .post('/api/auth/login', { loginId: staff.loginId, password: staff.password })
      ).status,
    ).toBe(401);
  });

  it('expires sessions after 30 days', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    ctx.setNow('2027-01-20T06:30:00Z');
    expect((await ctx.http(owner.cookie).get('/api/auth/me')).status).toBe(401);
  });

  it('forces a password change while the password is temporary', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    ctx.db.update(users).set({ mustChangePassword: true }).where(eq(users.id, owner.id)).run();
    const http = ctx.http(owner.cookie);
    expect((await http.get('/api/auth/me')).json.user.mustChangePassword).toBe(true);
    const blocked = await http.get('/api/institute');
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const ok = await http.post('/api/auth/change-password', {
      currentPassword: owner.password,
      newPassword: 'brand-new-pass',
    });
    expect(ok.status).toBe(200);
    expect((await http.get('/api/auth/me')).json.user.mustChangePassword).toBe(false);
  });

  it('change-password validates the current password and revokes other sessions', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const other = await ctx
      .http()
      .post('/api/auth/login', { loginId: owner.loginId, password: owner.password });
    const otherCookie = other.headers.get('set-cookie')!.split(';')[0]!;
    const http = ctx.http(owner.cookie);

    const wrong = await http.post('/api/auth/change-password', {
      currentPassword: 'x',
      newPassword: 'another-pass-1',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error.code).toBe('BAD_CURRENT_PASSWORD');
    const short = await http.post('/api/auth/change-password', {
      currentPassword: owner.password,
      newPassword: 'short',
    });
    expect(short.status).toBe(422);

    expect(
      (
        await http.post('/api/auth/change-password', {
          currentPassword: owner.password,
          newPassword: 'another-pass-1',
        })
      ).status,
    ).toBe(200);
    expect((await ctx.http(otherCookie).get('/api/auth/me')).status).toBe(401); // other device signed out
    expect((await http.get('/api/auth/me')).status).toBe(200); // this device stays in
    expect(ctx.db.select().from(sessions).all().length).toBe(1);
    expect(
      ctx.db.select().from(auditLog).where(eq(auditLog.action, 'auth.password_changed')).all(),
    ).toHaveLength(1);
    expect(
      (
        await ctx
          .http()
          .post('/api/auth/login', { loginId: owner.loginId, password: 'another-pass-1' })
      ).status,
    ).toBe(200);
  });

  it('family /me lists only their linked student', async () => {
    const ctx = createTestContext();
    const b = seedBatch(ctx);
    const a = await seedStudent(ctx, b.id, { name: 'Aarav' });
    await seedStudent(ctx, b.id, { name: 'Bhavya' });
    const me = await ctx.http(a.family.cookie).get('/api/auth/me');
    expect(me.json.students).toHaveLength(1);
    expect(me.json.students[0]).toMatchObject({
      name: 'Aarav',
      admissionNo: a.admissionNo,
      batches: [{ name: 'Std 10 Evening' }],
    });
  });

  it('never stores the raw session token or a plaintext password', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const token = owner.cookie.split('=')[1]!;
    const stored = ctx.db.select().from(sessions).all();
    expect(stored.every((s) => s.id !== token && s.id.length === 64)).toBe(true);
    expect(
      ctx.db
        .select()
        .from(users)
        .all()
        .every((u) => u.passwordHash.startsWith('scrypt$')),
    ).toBe(true);
  });

  it('rejects cross-origin unsafe requests', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const res = await ctx.app.request('/api/auth/logout', {
      method: 'POST',
      headers: { cookie: owner.cookie, origin: 'https://evil.example', host: 'iqra.test' },
    });
    expect(res.status).toBe(403);
    const same = await ctx.app.request('/api/auth/logout', {
      method: 'POST',
      headers: { cookie: owner.cookie, origin: 'https://iqra.test', host: 'iqra.test' },
    });
    expect(same.status).toBe(200);
  });

  it('answers unknown API routes with JSON 404 and sets no-store', async () => {
    const ctx: TestContext = createTestContext();
    const res = await ctx.http().get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe('NOT_FOUND');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await ctx.http().get('/healthz')).json).toEqual({ ok: true });
  });
});
