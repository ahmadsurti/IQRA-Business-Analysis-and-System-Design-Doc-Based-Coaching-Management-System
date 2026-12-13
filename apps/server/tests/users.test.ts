import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config';
import { openDatabase } from '../src/db/client';
import { auditLog, sessions, users } from '../src/db/schema';
import { verifyPassword } from '../src/lib/crypto';
import { HttpError } from '../src/lib/errors';
import { newId } from '../src/lib/ids';
import {
  CLI_ACTOR,
  createOwner,
  formatUserTable,
  listAllUsers,
  resetPasswordByLoginId,
} from '../src/modules/users/admin';
import { bootstrapInitialOwner } from '../src/modules/users/bootstrap';
import { updateUser } from '../src/modules/users/service';
import { createTestContext, type HttpResult, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent, seedUser, userCount } from './seed';

afterEach(() => vi.restoreAllMocks());

async function setup() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const student = await seedStudent(ctx, seedBatch(ctx).id);
  return { ctx, owner, staff, student };
}

const userRow = (ctx: TestContext, id: string) =>
  ctx.db.select().from(users).where(eq(users.id, id)).get()!;
const auditRows = (ctx: TestContext, action: string) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, action)).all();
const login = (ctx: TestContext, loginId: string, password: string) =>
  ctx.http().post('/api/auth/login', { loginId, password });
const cookieOf = (res: HttpResult) => res.headers.get('set-cookie')!.split(';')[0]!;
const sessionCount = (ctx: TestContext, userId: string) =>
  ctx.db.select().from(sessions).where(eq(sessions.userId, userId)).all().length;
const allAuditText = (ctx: TestContext) => JSON.stringify(ctx.db.select().from(auditLog).all());
const call = (
  http: ReturnType<TestContext['http']>,
  method: 'get' | 'post' | 'patch',
  url: string,
  body?: unknown,
) => (method === 'get' ? http.get(url) : http[method](url, body));

function thrown(fn: () => unknown): HttpError {
  try {
    fn();
  } catch (err) {
    return err as HttpError;
  }
  throw new Error('expected the call to throw');
}

const TEMP_PASSWORD = /^[a-hjkmnp-z2-9]{8}$/;
const USER_KEYS = ['active', 'createdAt', 'id', 'lastLoginAt', 'loginId', 'name', 'role'];

// ------------------------------------------------------------------ authorization
describe('owner-only endpoints', () => {
  const ENDPOINTS = [
    ['get', '/api/users', undefined],
    ['post', '/api/users/staff', { name: 'New Person', phone: '9811111111' }],
    ['patch', '/api/users/:staff', { name: 'Renamed' }],
    ['post', '/api/users/:staff/reset-password', undefined],
    ['get', '/api/audit', undefined],
  ] as const;

  it.each(ENDPOINTS)('%s %s refuses everyone but a settled owner', async (method, path, body) => {
    const { ctx, staff, student } = await setup();
    const url = path.replace(':staff', staff.id);
    const before = { users: userCount(ctx), staffName: userRow(ctx, staff.id).name };

    const anonymous = await call(ctx.http(), method, url, body);
    expect(anonymous.status).toBe(401);
    for (const cookie of [staff.cookie, student.family.cookie]) {
      const res = await call(ctx.http(cookie), method, url, body);
      expect(res.status).toBe(403);
      expect(res.json.error.code).toBe('FORBIDDEN');
    }

    const pending = await seedOwner(ctx, '9000000007');
    ctx.db.update(users).set({ mustChangePassword: true }).where(eq(users.id, pending.id)).run();
    const blocked = await call(ctx.http(pending.cookie), method, url, body);
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    expect(userCount(ctx)).toBe(before.users + 1); // only the owner seeded just above
    expect(userRow(ctx, staff.id).name).toBe(before.staffName);
    expect(ctx.db.select().from(auditLog).all()).toEqual([]);
  });
});

// ------------------------------------------------------------------ GET /users
describe('GET /users', () => {
  it('lists every login including family, by name ignoring case, with no secrets', async () => {
    const { ctx, owner } = await setup();
    await seedUser(ctx, 'staff', '9000000009', 'aaron adams');

    const res = await ctx.http(owner.cookie).get('/api/users');
    expect(res.status).toBe(200);
    expect(res.json.items.map((u: { name: string }) => u.name)).toEqual([
      'aaron adams',
      'Family of Student 1',
      'Olivia Owner',
      'Sam Staff',
    ]);
    for (const item of res.json.items) expect(Object.keys(item).sort()).toEqual(USER_KEYS);
    expect(res.json.items.find((u: { role: string }) => u.role === 'family')).toMatchObject({
      loginId: 'iq0001',
      active: true,
    });
    expect(JSON.stringify(res.json)).not.toMatch(/scrypt|passwordHash/);
  });

  it('reports when a user last signed in, or null if never', async () => {
    const { ctx, owner } = await setup();
    const created = await ctx
      .http(owner.cookie)
      .post('/api/users/staff', { name: 'Never Seen', phone: '9811111111' });
    const items = (await ctx.http(owner.cookie).get('/api/users')).json.items;
    expect(items.find((u: { id: string }) => u.id === created.json.user.id).lastLoginAt).toBeNull();
    expect(items.find((u: { id: string }) => u.id === owner.id).lastLoginAt).toBe(
      '2026-12-14T06:30:00.000Z',
    );
  });

  it('filters by role', async () => {
    const { ctx, owner } = await setup();
    const roles = async (role: string) =>
      (await ctx.http(owner.cookie).get(`/api/users?role=${role}`)).json.items.map(
        (u: { role: string }) => u.role,
      );
    expect(await roles('owner')).toEqual(['owner']);
    expect(await roles('staff')).toEqual(['staff']);
    expect(await roles('family')).toEqual(['family']);
    expect((await ctx.http(owner.cookie).get('/api/users?role=admin')).status).toBe(422);
  });

  it('searches name or login id, ignoring case and spaces', async () => {
    const { ctx, owner } = await setup();
    const names = async (q: string) =>
      (await ctx.http(owner.cookie).get(`/api/users?q=${encodeURIComponent(q)}`)).json.items.map(
        (u: { name: string }) => u.name,
      );
    expect(await names('sAM')).toEqual(['Sam Staff']);
    expect(await names('0002')).toEqual(['Sam Staff']); // login id
    expect(await names('IQ 0001')).toEqual(['Family of Student 1']); // as typed on the login screen
    expect(await names('nobody')).toEqual([]);
    expect(await names('   ')).toHaveLength(3); // blank search is no search
    expect((await ctx.http(owner.cookie).get('/api/users?role=staff&q=family')).json.items).toEqual(
      [],
    );
  });

  it('treats % and _ in a search literally', async () => {
    const { ctx, owner } = await setup();
    for (const q of ['%', '_', 'S%f']) {
      const res = await ctx.http(owner.cookie).get(`/api/users?q=${encodeURIComponent(q)}`);
      expect(res.json.items).toEqual([]);
    }
  });

  it('returns at most 200 users', async () => {
    const { ctx, owner } = await setup();
    ctx.db
      .insert(users)
      .values(
        Array.from({ length: 205 }, (_, i) => ({
          id: newId(),
          role: 'family' as const,
          loginId: `bulk${i}`,
          name: `Bulk ${String(i).padStart(3, '0')}`,
          passwordHash: 'x',
        })),
      )
      .run();
    const items = (await ctx.http(owner.cookie).get('/api/users')).json.items;
    expect(items).toHaveLength(200);
    expect(items[0].name).toBe('Bulk 000');
    expect(items[199].name).toBe('Bulk 199');
  });
});

// ------------------------------------------------------------------ POST /users/staff
describe('POST /users/staff', () => {
  it('creates a staff login from a phone number and returns the credentials once', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .post('/api/users/staff', { name: '  Priya Nair ', phone: '+91 98765 43210' });

    expect(res.status).toBe(201);
    expect(res.json.user).toEqual({
      id: expect.any(String),
      role: 'staff',
      name: 'Priya Nair',
      loginId: '9876543210',
      active: true,
      lastLoginAt: null,
      createdAt: expect.any(String),
    });
    expect(res.json.credentials.loginId).toBe('9876543210');
    expect(res.json.credentials.tempPassword).toMatch(TEMP_PASSWORD);
    expect(Object.keys(res.json).sort()).toEqual(['credentials', 'user']);

    const row = userRow(ctx, res.json.user.id);
    expect(row.mustChangePassword).toBe(true);
    expect(row.passwordHash.startsWith('scrypt$')).toBe(true);
    expect(row.passwordHash).not.toContain(res.json.credentials.tempPassword);
    expect(await verifyPassword(res.json.credentials.tempPassword, row.passwordHash)).toBe(true);
    expect(JSON.stringify(res.json)).not.toContain('scrypt');
  });

  it('audits the creation without the password', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .post('/api/users/staff', { name: 'Priya Nair', phone: '9876543210' });
    const [entry] = auditRows(ctx, 'user.created');
    expect(entry).toMatchObject({
      actorId: owner.id,
      actorName: 'Olivia Owner',
      entity: 'user',
      entityId: res.json.user.id,
    });
    expect(entry!.summary).toContain('Priya Nair');
    expect(allAuditText(ctx)).not.toContain(res.json.credentials.tempPassword);
  });

  it('lets the new staff member sign in, then forces them to choose a password', async () => {
    const { ctx, owner } = await setup();
    const { json } = await ctx
      .http(owner.cookie)
      .post('/api/users/staff', { name: 'Priya Nair', phone: '9876543210' });

    const signedIn = await login(ctx, '9876543210', json.credentials.tempPassword);
    expect(signedIn.status).toBe(200);
    expect(signedIn.json.user).toMatchObject({ role: 'staff', mustChangePassword: true });
    const http = ctx.http(cookieOf(signedIn));
    expect((await http.get('/api/institute')).json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await http.post('/api/auth/change-password', {
      currentPassword: json.credentials.tempPassword,
      newPassword: 'a-better-password',
    });
    expect(changed.status).toBe(200);
    expect((await http.get('/api/institute')).status).toBe(200);
    expect((await http.get('/api/users')).status).toBe(403); // staff, not owner
  });

  it('rejects a phone that is already a login, in any format', async () => {
    const { ctx, owner } = await setup();
    const http = ctx.http(owner.cookie);
    expect(
      (await http.post('/api/users/staff', { name: 'First', phone: '9876543210' })).status,
    ).toBe(201);

    for (const phone of ['9876543210', '098765 43210', '+91-98765-43210', '9000000001']) {
      const res = await http.post('/api/users/staff', { name: 'Second', phone });
      expect(res.status).toBe(409);
      expect(res.json.error.code).toBe('LOGIN_EXISTS');
      expect(res.json.error.fields.phone).toBeTruthy();
    }
    expect(auditRows(ctx, 'user.created')).toHaveLength(1);
    expect(ctx.db.select().from(users).where(eq(users.loginId, '9876543210')).all()).toHaveLength(
      1,
    );
  });

  it.each([
    ['no name', { phone: '9876543210' }, 'name'],
    ['a one-letter name', { name: 'P', phone: '9876543210' }, 'name'],
    ['a name that is too long', { name: 'x'.repeat(81), phone: '9876543210' }, 'name'],
    ['no phone', { name: 'Priya Nair' }, 'phone'],
    ['a short phone', { name: 'Priya Nair', phone: '12345' }, 'phone'],
    ['a phone that does not start 6-9', { name: 'Priya Nair', phone: '5876543210' }, 'phone'],
    ['letters in the phone', { name: 'Priya Nair', phone: '98765abcde' }, 'phone'],
  ])('rejects %s with 422', async (_label, body, field) => {
    const { ctx, owner } = await setup();
    const before = userCount(ctx);
    const res = await ctx.http(owner.cookie).post('/api/users/staff', body);
    expect(res.status).toBe(422);
    expect(res.json.error.fields[field]).toBeTruthy();
    expect(userCount(ctx)).toBe(before);
  });
});

// ------------------------------------------------------------------ PATCH /users/:id
describe('PATCH /users/:id', () => {
  it('renames a user and audits the before and after', async () => {
    const { ctx, owner, staff } = await setup();
    ctx.setNow('2026-12-15T09:00:00Z');
    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/users/${staff.id}`, { name: 'Samira Staff' });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      id: staff.id,
      name: 'Samira Staff',
      role: 'staff',
      active: true,
    });
    expect(Object.keys(res.json).sort()).toEqual(USER_KEYS);
    expect(userRow(ctx, staff.id).updatedAt).toBe('2026-12-15T09:00:00.000Z');

    const [entry] = auditRows(ctx, 'user.updated');
    expect(entry).toMatchObject({ actorId: owner.id, entity: 'user', entityId: staff.id });
    expect(JSON.parse(entry!.details!)).toEqual({
      before: { name: 'Sam Staff' },
      after: { name: 'Samira Staff' },
    });
  });

  it('deactivates and reactivates', async () => {
    const { ctx, owner, staff } = await setup();
    const http = ctx.http(owner.cookie);
    const off = await http.patch(`/api/users/${staff.id}`, { active: false });
    expect(off.json.active).toBe(false);
    const on = await http.patch(`/api/users/${staff.id}`, { active: true });
    expect(on.json.active).toBe(true);
    expect(auditRows(ctx, 'user.updated').map((e) => e.summary)).toEqual([
      expect.stringContaining('deactivated'),
      expect.stringContaining('reactivated'),
    ]);
  });

  it('ends every session of a deactivated user and blocks sign-in until reactivated', async () => {
    const { ctx, owner, staff } = await setup();
    const second = cookieOf(await login(ctx, staff.loginId, staff.password));
    expect(sessionCount(ctx, staff.id)).toBe(2);

    await ctx.http(owner.cookie).patch(`/api/users/${staff.id}`, { active: false });

    expect(sessionCount(ctx, staff.id)).toBe(0);
    expect((await ctx.http(staff.cookie).get('/api/auth/me')).status).toBe(401);
    expect((await ctx.http(second).get('/api/auth/me')).status).toBe(401);
    expect((await login(ctx, staff.loginId, staff.password)).status).toBe(401);

    await ctx.http(owner.cookie).patch(`/api/users/${staff.id}`, { active: true });
    expect((await login(ctx, staff.loginId, staff.password)).status).toBe(200);
  });

  it('can deactivate a family login, which signs them out', async () => {
    const { ctx, owner, student } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/users/${student.family.id}`, { active: false });
    expect(res.status).toBe(200);
    expect((await ctx.http(student.family.cookie).get('/api/auth/me')).status).toBe(401);
  });

  it('changes a role, and the new role applies to the existing session at once', async () => {
    const { ctx, owner, staff } = await setup();
    expect((await ctx.http(staff.cookie).get('/api/users')).status).toBe(403);

    const up = await ctx.http(owner.cookie).patch(`/api/users/${staff.id}`, { role: 'owner' });
    expect(up.json.role).toBe('owner');
    expect((await ctx.http(staff.cookie).get('/api/users')).status).toBe(200);
    expect(JSON.parse(auditRows(ctx, 'user.updated')[0]!.details!)).toEqual({
      before: { role: 'staff' },
      after: { role: 'owner' },
    });

    // With two owners, one may demote the other.
    const down = await ctx.http(owner.cookie).patch(`/api/users/${staff.id}`, { role: 'staff' });
    expect(down.json.role).toBe('staff');
    expect((await ctx.http(staff.cookie).get('/api/users')).status).toBe(403);
  });

  it('changes several fields in one audited update', async () => {
    const { ctx, owner, staff } = await setup();
    await ctx
      .http(owner.cookie)
      .patch(`/api/users/${staff.id}`, { name: 'Sam Senior', role: 'owner', active: true });
    const [entry] = auditRows(ctx, 'user.updated');
    expect(JSON.parse(entry!.details!)).toEqual({
      before: { name: 'Sam Staff', role: 'staff' },
      after: { name: 'Sam Senior', role: 'owner' },
    });
  });

  it('writes nothing for an empty or unchanged patch', async () => {
    const { ctx, owner, staff } = await setup();
    const http = ctx.http(owner.cookie);
    expect((await http.patch(`/api/users/${staff.id}`, {})).status).toBe(200);
    const same = await http.patch(`/api/users/${staff.id}`, {
      name: 'Sam Staff',
      active: true,
      role: 'staff',
    });
    expect(same.status).toBe(200);
    expect(auditRows(ctx, 'user.updated')).toHaveLength(0);
  });

  it('answers 404 for an unknown user', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).patch('/api/users/nope', { name: 'Nobody' });
    expect(res.status).toBe(404);
  });

  it.each([
    ['turning someone into family', { role: 'family' }, 'role'],
    ['an unknown role', { role: 'admin' }, 'role'],
    ['a one-letter name', { name: 'S' }, 'name'],
    ['a name that is too long', { name: 'x'.repeat(81) }, 'name'],
    ['active sent as text', { active: 'yes' }, 'active'],
  ])('rejects %s with 422', async (_label, body, field) => {
    const { ctx, owner, staff } = await setup();
    const res = await ctx.http(owner.cookie).patch(`/api/users/${staff.id}`, body);
    expect(res.status).toBe(422);
    expect(res.json.error.fields[field]).toBeTruthy();
    expect(userRow(ctx, staff.id)).toMatchObject({
      name: 'Sam Staff',
      role: 'staff',
      active: true,
    });
  });

  it('never changes the role of a family login, but still allows renaming it', async () => {
    const { ctx, owner, student } = await setup();
    const http = ctx.http(owner.cookie);
    for (const role of ['owner', 'staff']) {
      const res = await http.patch(`/api/users/${student.family.id}`, { role });
      expect(res.status).toBe(400);
      expect(res.json.error.code).toBe('FAMILY_ROLE_LOCKED');
    }
    expect(userRow(ctx, student.family.id).role).toBe('family');
    expect(auditRows(ctx, 'user.updated')).toHaveLength(0);

    const renamed = await http.patch(`/api/users/${student.family.id}`, {
      name: 'Parents of Aarav',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.json).toMatchObject({ name: 'Parents of Aarav', role: 'family' });
  });

  it('does not let a family login be given a role together with a harmless change', async () => {
    const { ctx, owner, student } = await setup();
    const res = await ctx
      .http(owner.cookie)
      .patch(`/api/users/${student.family.id}`, { name: 'Sneaky', role: 'owner' });
    expect(res.status).toBe(400);
    expect(userRow(ctx, student.family.id)).toMatchObject({
      role: 'family',
      name: 'Family of Student 1',
    });
  });

  describe('self-protection', () => {
    it('stops owners deactivating or demoting themselves, even with another owner around', async () => {
      const { ctx, owner } = await setup();
      await seedOwner(ctx, '9000000003');
      const http = ctx.http(owner.cookie);
      for (const body of [{ active: false }, { role: 'staff' }, { active: false, role: 'staff' }]) {
        const res = await http.patch(`/api/users/${owner.id}`, body);
        expect(res.status).toBe(400);
        expect(res.json.error.code).toBe('SELF_CHANGE');
      }
      expect(userRow(ctx, owner.id)).toMatchObject({ role: 'owner', active: true });
      expect((await http.get('/api/auth/me')).status).toBe(200);
      expect(auditRows(ctx, 'user.updated')).toHaveLength(0);
    });

    it('still lets owners rename themselves or repeat their current state', async () => {
      const { ctx, owner } = await setup();
      const http = ctx.http(owner.cookie);
      const renamed = await http.patch(`/api/users/${owner.id}`, {
        name: 'Olivia O.',
        role: 'owner',
        active: true,
      });
      expect(renamed.status).toBe(200);
      expect(renamed.json.name).toBe('Olivia O.');
    });

    it('lets one owner demote another, after which the survivor cannot demote or deactivate themselves', async () => {
      const { ctx, owner } = await setup();
      const second = await seedOwner(ctx, '9000000003');
      const http = ctx.http(owner.cookie);

      expect((await http.patch(`/api/users/${second.id}`, { role: 'staff' })).status).toBe(200);
      const self = await http.patch(`/api/users/${owner.id}`, { active: false });
      expect(self.status).toBe(400);
      expect(ctx.db.select().from(users).where(eq(users.role, 'owner')).all()).toHaveLength(1);
    });
  });

  describe('the last active owner', () => {
    // Callers are always active owners, so this only triggers for a caller who is not the target
    // when no other owner is active; the service enforces it against the rows, not the caller.
    const outsider = { id: 'someone-else', name: 'Break-glass' };
    const now = new Date('2026-12-14T06:30:00Z');

    it('cannot be deactivated or demoted', async () => {
      const { ctx, owner } = await setup();
      for (const patch of [{ active: false }, { role: 'staff' as const }]) {
        const err = thrown(() => updateUser(ctx.db, outsider, owner.id, patch, now));
        expect(err).toBeInstanceOf(HttpError);
        expect(err).toMatchObject({ status: 409, code: 'LAST_OWNER' });
      }
      expect(userRow(ctx, owner.id)).toMatchObject({ role: 'owner', active: true });
      expect(auditRows(ctx, 'user.updated')).toHaveLength(0);
    });

    it('may be changed once another active owner exists', async () => {
      const { ctx, owner } = await setup();
      const second = await seedOwner(ctx, '9000000003');
      expect(updateUser(ctx.db, outsider, owner.id, { active: false }, now).active).toBe(false);
      expect(userRow(ctx, owner.id).active).toBe(false);
      expect(userRow(ctx, second.id).role).toBe('owner');
    });

    it('is not rescued by an owner who is deactivated', async () => {
      const { ctx, owner } = await setup();
      const second = await seedOwner(ctx, '9000000003');
      ctx.db.update(users).set({ active: false }).where(eq(users.id, second.id)).run();
      expect(
        thrown(() => updateUser(ctx.db, outsider, owner.id, { role: 'staff' }, now)),
      ).toMatchObject({
        code: 'LAST_OWNER',
      });
    });

    it('does not block changes that keep them an active owner, or changes to other users', async () => {
      const { ctx, owner, staff } = await setup();
      expect(updateUser(ctx.db, outsider, owner.id, { name: 'Olivia Renamed' }, now).name).toBe(
        'Olivia Renamed',
      );
      expect(updateUser(ctx.db, outsider, staff.id, { active: false }, now).active).toBe(false);
    });
  });

  it('rolls everything back when the audit entry cannot be written', async () => {
    const { ctx, owner, staff } = await setup();
    ctx.sqlite.exec(
      `CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log
       WHEN NEW.action = 'user.updated'
       BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`,
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await ctx.http(owner.cookie).patch(`/api/users/${staff.id}`, { active: false });
    expect(res.status).toBe(500);
    expect(userRow(ctx, staff.id).active).toBe(true);
    expect(sessionCount(ctx, staff.id)).toBe(1); // the sessions were not deleted either
    expect((await ctx.http(staff.cookie).get('/api/auth/me')).status).toBe(200);
  });
});

// ------------------------------------------------------------------ POST /users/:id/reset-password
describe('POST /users/:id/reset-password', () => {
  it('issues a new temporary password, signs the user out and forces a change', async () => {
    const { ctx, owner, staff } = await setup();
    const res = await ctx.http(owner.cookie).post(`/api/users/${staff.id}/reset-password`);

    expect(res.status).toBe(200);
    expect(Object.keys(res.json)).toEqual(['credentials']);
    expect(res.json.credentials.loginId).toBe(staff.loginId);
    const temp = res.json.credentials.tempPassword;
    expect(temp).toMatch(TEMP_PASSWORD);

    expect(sessionCount(ctx, staff.id)).toBe(0);
    expect((await ctx.http(staff.cookie).get('/api/auth/me')).status).toBe(401);
    expect((await login(ctx, staff.loginId, staff.password)).status).toBe(401); // old password dead
    const fresh = await login(ctx, staff.loginId, temp);
    expect(fresh.status).toBe(200);
    expect(fresh.json.user.mustChangePassword).toBe(true);
    expect((await ctx.http(cookieOf(fresh)).get('/api/institute')).json.error.code).toBe(
      'PASSWORD_CHANGE_REQUIRED',
    );
  });

  it('clears failed attempts and a lock-out', async () => {
    const { ctx, owner, staff } = await setup();
    ctx.db
      .update(users)
      .set({ failedLogins: 4, lockedUntil: '2026-12-14T07:00:00.000Z' })
      .where(eq(users.id, staff.id))
      .run();
    const locked = await login(ctx, staff.loginId, staff.password);
    expect(locked.status).toBe(429);

    const res = await ctx.http(owner.cookie).post(`/api/users/${staff.id}/reset-password`);
    expect(userRow(ctx, staff.id)).toMatchObject({
      failedLogins: 0,
      lockedUntil: null,
      mustChangePassword: true,
    });
    expect((await login(ctx, staff.loginId, res.json.credentials.tempPassword)).status).toBe(200);
  });

  it('works for a family login, which keeps signing in with the admission number', async () => {
    const { ctx, owner, student } = await setup();
    const res = await ctx.http(owner.cookie).post(`/api/users/${student.family.id}/reset-password`);
    expect(res.status).toBe(200);
    expect(res.json.credentials.loginId).toBe('iq0001');
    expect((await ctx.http(student.family.cookie).get('/api/auth/me')).status).toBe(401);
    const signedIn = await login(ctx, 'IQ0001', res.json.credentials.tempPassword);
    expect(signedIn.status).toBe(200);
    expect(signedIn.json.user).toMatchObject({ role: 'family', mustChangePassword: true });
  });

  it('works on the caller themselves, ending their own session', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).post(`/api/users/${owner.id}/reset-password`);
    expect(res.status).toBe(200);
    expect((await ctx.http(owner.cookie).get('/api/auth/me')).status).toBe(401);
    expect((await login(ctx, owner.loginId, res.json.credentials.tempPassword)).status).toBe(200);
  });

  it('audits the reset and never writes the password anywhere', async () => {
    const { ctx, owner, staff } = await setup();
    const res = await ctx.http(owner.cookie).post(`/api/users/${staff.id}/reset-password`);
    const [entry] = auditRows(ctx, 'user.password_reset');
    expect(entry).toMatchObject({
      actorId: owner.id,
      actorName: 'Olivia Owner',
      entity: 'user',
      entityId: staff.id,
      details: null,
    });
    expect(entry!.summary).toContain('Sam Staff');
    expect(allAuditText(ctx)).not.toContain(res.json.credentials.tempPassword);
    expect(allAuditText(ctx)).not.toContain(userRow(ctx, staff.id).passwordHash);
  });

  it('answers 404 for an unknown user and writes nothing', async () => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).post('/api/users/nope/reset-password');
    expect(res.status).toBe(404);
    expect(auditRows(ctx, 'user.password_reset')).toHaveLength(0);
  });

  it('changes nothing when the audit entry cannot be written', async () => {
    const { ctx, owner, staff } = await setup();
    const hash = userRow(ctx, staff.id).passwordHash;
    ctx.sqlite.exec(
      `CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log
       WHEN NEW.action = 'user.password_reset'
       BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`,
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await ctx.http(owner.cookie).post(`/api/users/${staff.id}/reset-password`);
    expect(res.status).toBe(500);
    expect(userRow(ctx, staff.id)).toMatchObject({ passwordHash: hash, mustChangePassword: false });
    expect((await ctx.http(staff.cookie).get('/api/auth/me')).status).toBe(200);
  });
});

// ------------------------------------------------------------------ GET /audit
describe('GET /audit', () => {
  const insertAudit = (ctx: TestContext, rows: { id: string; at: string }[]) =>
    ctx.db
      .insert(auditLog)
      .values(
        rows.map((r) => ({
          ...r,
          actorName: null,
          action: 'test.event',
          entity: 'test',
          summary: r.id,
        })),
      )
      .run();
  const stamp = (i: number) => new Date(Date.UTC(2026, 11, 1, 10, 0, i)).toISOString();
  const ids = (res: HttpResult) => res.json.items.map((e: { id: string }) => e.id);

  it('lists what the other endpoints wrote, newest first, without internal details', async () => {
    const { ctx, owner, staff } = await setup();
    const http = ctx.http(owner.cookie);
    await http.post('/api/users/staff', { name: 'Priya Nair', phone: '9876543210' });
    await http.patch(`/api/users/${staff.id}`, { name: 'Samira' });
    await http.post(`/api/users/${staff.id}/reset-password`);

    const res = await http.get('/api/audit');
    expect(res.status).toBe(200);
    expect(res.json.items.map((e: { action: string }) => e.action)).toEqual([
      'user.password_reset',
      'user.updated',
      'user.created',
    ]);
    expect(Object.keys(res.json.items[0]).sort()).toEqual([
      'action',
      'actorName',
      'at',
      'entity',
      'entityId',
      'id',
      'summary',
    ]);
    expect(res.json.items[0]).toMatchObject({
      actorName: 'Olivia Owner',
      entity: 'user',
      entityId: staff.id,
    });
  });

  it('orders by time, then by insertion order for entries in the same millisecond', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    insertAudit(ctx, [
      { id: 'c', at: stamp(3) },
      { id: 'a', at: stamp(1) },
      { id: 'tie-1', at: stamp(2) },
      { id: 'tie-2', at: stamp(2) },
      { id: 'tie-3', at: stamp(2) },
    ]);
    expect(ids(await ctx.http(owner.cookie).get('/api/audit'))).toEqual([
      'c',
      'tie-3',
      'tie-2',
      'tie-1',
      'a',
    ]);
  });

  it('pages with limit and before, covering every entry exactly once', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    insertAudit(
      ctx,
      Array.from({ length: 7 }, (_, i) => ({ id: `e${i + 1}`, at: stamp(i + 1) })),
    );
    const http = ctx.http(owner.cookie);

    const seen: string[] = [];
    let url = '/api/audit?limit=3';
    for (let page = 0; page < 5; page++) {
      const res = await http.get(url);
      if (res.json.items.length === 0) break;
      seen.push(...ids(res));
      url = `/api/audit?limit=3&before=${encodeURIComponent(res.json.items.at(-1).at)}`;
    }
    expect(seen).toEqual(['e7', 'e6', 'e5', 'e4', 'e3', 'e2', 'e1']);
  });

  it('treats before as exclusive and accepts any ISO instant', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    insertAudit(
      ctx,
      Array.from({ length: 6 }, (_, i) => ({ id: `e${i + 1}`, at: stamp(i + 1) })),
    );
    const http = ctx.http(owner.cookie);

    // 10:00:04 is e4's own instant, so e4 itself is excluded.
    expect(
      ids(await http.get(`/api/audit?before=${encodeURIComponent('2026-12-01T10:00:04.000Z')}`)),
    ).toEqual(['e3', 'e2', 'e1']);
    expect(
      ids(await http.get(`/api/audit?before=${encodeURIComponent('2026-12-01T10:00:04Z')}`)),
    ).toEqual(['e3', 'e2', 'e1']);
    expect(
      ids(await http.get(`/api/audit?before=${encodeURIComponent('2026-12-01T15:30:04+05:30')}`)),
    ).toEqual(['e3', 'e2', 'e1']);
    expect(
      ids(await http.get(`/api/audit?before=${encodeURIComponent('2026-12-01T10:00:04.001Z')}`)),
    ).toEqual(['e4', 'e3', 'e2', 'e1']);
  });

  it('never skips entries written in the same millisecond at a page boundary', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    insertAudit(ctx, [
      { id: 'old-1', at: stamp(1) },
      { id: 'old-2', at: stamp(2) },
      ...[1, 2, 3, 4, 5].map((n) => ({ id: `bulk-${n}`, at: stamp(5) })),
      { id: 'new-1', at: stamp(8) },
      { id: 'new-2', at: stamp(9) },
    ]);
    const http = ctx.http(owner.cookie);

    // limit=4 would end after bulk-4, mid-group: the page grows to hold the whole group.
    const first = await http.get('/api/audit?limit=4');
    expect(ids(first)).toEqual([
      'new-2',
      'new-1',
      'bulk-5',
      'bulk-4',
      'bulk-3',
      'bulk-2',
      'bulk-1',
    ]);
    const second = await http.get(
      `/api/audit?limit=4&before=${encodeURIComponent(first.json.items.at(-1).at)}`,
    );
    expect(ids(second)).toEqual(['old-2', 'old-1']);
  });

  it('defaults to 100 entries and allows up to 500', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    insertAudit(
      ctx,
      Array.from({ length: 120 }, (_, i) => ({ id: `e${i}`, at: stamp(i) })),
    );
    const http = ctx.http(owner.cookie);

    const byDefault = await http.get('/api/audit');
    expect(byDefault.json.items).toHaveLength(100);
    expect(byDefault.json.items[0].id).toBe('e119');
    expect((await http.get('/api/audit?limit=500')).json.items).toHaveLength(120);
    expect((await http.get('/api/audit?limit=5')).json.items).toHaveLength(5);
  });

  it.each([
    ['limit above 500', 'limit=501'],
    ['limit of 0', 'limit=0'],
    ['a negative limit', 'limit=-1'],
    ['a fractional limit', 'limit=1.5'],
    ['a non-numeric limit', 'limit=lots'],
    ['a date without a time', 'before=2026-12-01'],
    ['a before that is not a date', 'before=yesterday'],
  ])('rejects %s with 422', async (_label, query) => {
    const { ctx, owner } = await setup();
    const res = await ctx.http(owner.cookie).get(`/api/audit?${query}`);
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('VALIDATION');
  });

  it('is empty on a fresh database', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    expect((await ctx.http(owner.cookie).get('/api/audit')).json).toEqual({ items: [] });
  });
});

// ------------------------------------------------------------------ bootstrap
describe('bootstrapInitialOwner', () => {
  const env = { INITIAL_OWNER_NAME: 'Asha Verma', INITIAL_OWNER_PHONE: '98765 43210' };
  const spies = () => ({
    log: vi.spyOn(console, 'log').mockImplementation(() => {}),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
  });
  const run = (ctx: TestContext, overrides: Record<string, string> = {}) =>
    bootstrapInitialOwner(ctx.db, loadConfig({ NODE_ENV: 'test', ...overrides }));
  const owners = (ctx: TestContext) =>
    ctx.db.select().from(users).where(eq(users.role, 'owner')).all();

  it('creates the owner and prints the credentials once in a banner', async () => {
    const ctx = createTestContext();
    const { log, warn } = spies();
    await run(ctx, env);

    const [owner] = owners(ctx);
    expect(owner).toMatchObject({
      name: 'Asha Verma',
      loginId: '9876543210',
      role: 'owner',
      active: true,
      mustChangePassword: true,
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    const banner = String(log.mock.calls[0]![0]);
    expect(banner.split('\n').length).toBeGreaterThan(5);
    expect(banner).toContain('Asha Verma');
    const printedId = /Login ID:\s+(\S+)/.exec(banner)![1]!;
    const printedPassword = /Temp password:\s+(\S+)/.exec(banner)![1]!;
    expect(printedId).toBe('9876543210');
    expect(printedPassword).toMatch(TEMP_PASSWORD);
    expect(await verifyPassword(printedPassword, owner!.passwordHash)).toBe(true);
    expect(allAuditText(ctx)).not.toContain(printedPassword);
  });

  it('records the creation in the audit log as the system', async () => {
    const ctx = createTestContext();
    spies();
    await run(ctx, env);
    const [entry] = auditRows(ctx, 'user.created');
    expect(entry).toMatchObject({ actorId: null, actorName: 'System', entity: 'user' });
  });

  it('yields an owner who can sign in, must change the password, and then manage users', async () => {
    const ctx = createTestContext();
    const { log } = spies();
    await run(ctx, env);
    const password = /Temp password:\s+(\S+)/.exec(String(log.mock.calls[0]![0]))![1]!;

    const signedIn = await login(ctx, '9876543210', password);
    expect(signedIn.status).toBe(200);
    const http = ctx.http(cookieOf(signedIn));
    expect((await http.get('/api/users')).json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    await http.post('/api/auth/change-password', {
      currentPassword: password,
      newPassword: 'my-own-password',
    });
    expect((await http.get('/api/users')).status).toBe(200);
  });

  it('is idempotent: a second run neither creates nor prints anything', async () => {
    const ctx = createTestContext();
    const { log, warn } = spies();
    await run(ctx, env);
    await run(ctx, env);
    await run(ctx, {
      ...env,
      INITIAL_OWNER_NAME: 'Someone Else',
      INITIAL_OWNER_PHONE: '9123456780',
    });
    expect(owners(ctx)).toHaveLength(1);
    expect(userCount(ctx)).toBe(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('does nothing when an owner already exists', async () => {
    const ctx = createTestContext();
    await seedOwner(ctx);
    const { log, warn } = spies();
    await run(ctx, env);
    await run(ctx, {});
    expect(userCount(ctx)).toBe(1);
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('counts a deactivated owner as an owner', async () => {
    const ctx = createTestContext();
    const old = await seedOwner(ctx);
    ctx.db.update(users).set({ active: false }).where(eq(users.id, old.id)).run();
    spies();
    await run(ctx, env);
    expect(userCount(ctx)).toBe(1);
  });

  it.each([
    [
      'a phone that is not a mobile number',
      { INITIAL_OWNER_PHONE: '12345' },
      /10-digit mobile number/,
    ],
    ['a name that is too short', { INITIAL_OWNER_NAME: 'A' }, /name/],
    ['a blank name', { INITIAL_OWNER_NAME: '   ' }, /name/],
  ])('warns instead of throwing for %s', async (_label, override, message) => {
    const ctx = createTestContext();
    const { log, warn } = spies();
    await expect(run(ctx, { ...env, ...override })).resolves.toBeUndefined();
    expect(userCount(ctx)).toBe(0);
    expect(log).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const output = String(warn.mock.calls[0]![0]);
    expect(output).toMatch(message);
    expect(output).toContain('INITIAL_OWNER_');
    expect(output).toContain('create-owner'); // points at the alternative
  });

  it('warns when only one of the two variables is set', async () => {
    const cases: Record<string, string>[] = [
      { INITIAL_OWNER_NAME: 'Asha Verma' },
      { INITIAL_OWNER_PHONE: '9876543210' },
    ];
    for (const only of cases) {
      const ctx = createTestContext();
      const { warn } = spies();
      await run(ctx, only);
      expect(userCount(ctx)).toBe(0);
      expect(String(warn.mock.calls[0]![0])).toMatch(
        /both INITIAL_OWNER_NAME and INITIAL_OWNER_PHONE/,
      );
      vi.restoreAllMocks();
    }
  });

  it('tells the operator what to do when no owner exists and nothing is configured', async () => {
    const ctx = createTestContext();
    const { log, warn } = spies();
    await run(ctx, {});
    expect(userCount(ctx)).toBe(0);
    expect(log).not.toHaveBeenCalled();
    expect(String(warn.mock.calls[0]![0])).toContain('create-owner');
  });

  it('warns when the phone already belongs to another login', async () => {
    const ctx = createTestContext();
    await seedUser(ctx, 'staff', '9876543210', 'Existing Staff');
    const { log, warn } = spies();
    await run(ctx, env);
    expect(owners(ctx)).toHaveLength(0);
    expect(log).not.toHaveBeenCalled();
    expect(String(warn.mock.calls[0]![0])).toContain('already has a login');
  });
});

// ------------------------------------------------------------------ operator functions
describe('admin functions', () => {
  it('createOwner makes an owner with a temporary password and audits it as the command line', async () => {
    const ctx = createTestContext();
    const { user, credentials } = await createOwner(ctx.db, {
      name: 'Asha Verma',
      phone: '+91 98765 43210',
    });
    expect(user).toMatchObject({
      role: 'owner',
      name: 'Asha Verma',
      loginId: '9876543210',
      active: true,
    });
    expect(credentials).toEqual({
      loginId: '9876543210',
      tempPassword: expect.stringMatching(TEMP_PASSWORD),
    });
    const row = userRow(ctx, user.id);
    expect(row.mustChangePassword).toBe(true);
    expect(await verifyPassword(credentials.tempPassword, row.passwordHash)).toBe(true);
    expect(auditRows(ctx, 'user.created')[0]).toMatchObject({
      actorId: null,
      actorName: CLI_ACTOR.name,
    });
    expect(allAuditText(ctx)).not.toContain(credentials.tempPassword);
  });

  it.each([
    [
      'an invalid phone',
      { name: 'Asha Verma', phone: '12345' },
      /phone: Enter a 10-digit mobile number/,
    ],
    ['a name that is too short', { name: 'A', phone: '9876543210' }, /name:/],
    ['an empty phone', { name: 'Asha Verma', phone: '' }, /phone:/],
  ])('createOwner rejects %s and creates nothing', async (_label, input, message) => {
    const ctx = createTestContext();
    await expect(createOwner(ctx.db, input)).rejects.toThrow(message);
    expect(userCount(ctx)).toBe(0);
  });

  it('createOwner refuses a phone that is already a login', async () => {
    const ctx = createTestContext();
    await seedStaff(ctx, '9876543210');
    await expect(createOwner(ctx.db, { name: 'Asha Verma', phone: '98765 43210' })).rejects.toThrow(
      /9876543210 already has a login/,
    );
    expect(userCount(ctx)).toBe(1);
  });

  it('resetPasswordByLoginId resets any login, however the id is typed, and signs the user out', async () => {
    const ctx = createTestContext();
    const student = await seedStudent(ctx, seedBatch(ctx).id, { admissionNo: 'IQ0042' });
    ctx.db.update(users).set({ failedLogins: 3 }).where(eq(users.id, student.family.id)).run();

    const credentials = await resetPasswordByLoginId(ctx.db, ' IQ 0042 ');
    expect(credentials).toEqual({
      loginId: 'iq0042',
      tempPassword: expect.stringMatching(TEMP_PASSWORD),
    });
    expect(sessionCount(ctx, student.family.id)).toBe(0);
    expect(userRow(ctx, student.family.id)).toMatchObject({
      mustChangePassword: true,
      failedLogins: 0,
    });
    expect((await login(ctx, 'iq0042', credentials.tempPassword)).status).toBe(200);
    expect(auditRows(ctx, 'user.password_reset')[0]).toMatchObject({ actorName: CLI_ACTOR.name });
  });

  it('resetPasswordByLoginId fails clearly for an unknown login', async () => {
    const ctx = createTestContext();
    await expect(resetPasswordByLoginId(ctx.db, '0000000000')).rejects.toThrow(
      'No user has the login ID "0000000000"',
    );
    expect(auditRows(ctx, 'user.password_reset')).toHaveLength(0);
  });

  it('listAllUsers puts owners first, then staff, then family, uncapped', async () => {
    const ctx = createTestContext();
    await seedStudent(ctx, seedBatch(ctx).id);
    await seedStaff(ctx);
    await seedOwner(ctx);
    ctx.db
      .insert(users)
      .values(
        Array.from({ length: 205 }, (_, i) => ({
          id: newId(),
          role: 'family' as const,
          loginId: `bulk${i}`,
          name: `Bulk ${i}`,
          passwordHash: 'x',
        })),
      )
      .run();
    const rows = listAllUsers(ctx.db);
    expect(rows).toHaveLength(208);
    expect(rows.slice(0, 3).map((u) => u.role)).toEqual(['owner', 'staff', 'family']);
  });

  it('formatUserTable aligns columns and shows status and last sign-in', async () => {
    const ctx = createTestContext();
    await seedOwner(ctx);
    const quiet = await seedStaff(ctx);
    ctx.db
      .update(users)
      .set({ active: false, lastLoginAt: null })
      .where(eq(users.id, quiet.id))
      .run();

    const [header, ...lines] = formatUserTable(listAllUsers(ctx.db));
    expect(header).toMatch(/^ROLE\s+LOGIN ID\s+NAME\s+STATUS\s+LAST SIGN-IN$/);
    const loginColumn = header!.indexOf('LOGIN ID');
    expect(lines[0]!.slice(loginColumn, loginColumn + 10)).toBe('9000000001');
    expect(lines[1]!.slice(loginColumn, loginColumn + 10)).toBe('9000000002');
    expect(lines[0]).toContain('active');
    expect(lines[0]).toContain('2026-12-14T06:30:00.000Z');
    expect(lines[1]).toContain('inactive');
    expect(lines[1]).toContain('never');
    expect(formatUserTable([])).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ the real CLI process
// Each spawn pays the full start-up cost of tsx, so these run side by side and share few spawns.
describe.concurrent('cli', () => {
  const serverDir = fileURLToPath(new URL('..', import.meta.url));
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const freshDb = () => {
    const dir = mkdtempSync(join(tmpdir(), 'iqra-cli-'));
    dirs.push(dir);
    return join(dir, 'data', 'iqra.db'); // the data folder does not exist yet
  };
  const cli = (databasePath: string, args: string[], env: Record<string, string> = {}) =>
    new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
      execFile(
        process.execPath,
        ['--import', 'tsx', 'src/cli.ts', ...args],
        { cwd: serverDir, env: { ...process.env, DATABASE_PATH: databasePath, ...env } },
        (err, stdout, stderr) =>
          resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, stdout, stderr }),
      );
    });

  it('creates an owner, lists users and resets a password against a real database file', {
    timeout: 180_000,
  }, async () => {
    const db = freshDb();
    const created = await cli(db, [
      'create-owner',
      '--name',
      'Asha Verma',
      '--phone',
      '+91 98765 43210',
    ]);
    expect(created.code).toBe(0);
    expect(created.stdout).toContain('Owner created: Asha Verma');
    expect(created.stdout).toMatch(/Login ID:\s+9876543210/);
    const firstPassword = /Temp password:\s+(\S+)/.exec(created.stdout)![1]!;
    expect(firstPassword).toMatch(TEMP_PASSWORD);

    const [listed, reset] = await Promise.all([
      cli(db, ['list-users']),
      cli(db, ['reset-password', '98765 43210']), // typed with a space, as people do
    ]);
    expect(listed.code).toBe(0);
    expect(listed.stdout).toMatch(/owner\s+9876543210\s+Asha Verma\s+active\s+never/);
    expect(reset.code).toBe(0);
    const secondPassword = /Temp password:\s+(\S+)/.exec(reset.stdout)![1]!;
    expect(secondPassword).not.toBe(firstPassword);

    // The CLI released the file, and what it wrote is real: only the new password works.
    const { db: opened, sqlite } = openDatabase(db);
    try {
      const row = opened.select().from(users).where(eq(users.loginId, '9876543210')).get()!;
      expect(row).toMatchObject({ role: 'owner', mustChangePassword: true });
      expect(await verifyPassword(secondPassword, row.passwordHash)).toBe(true);
      expect(await verifyPassword(firstPassword, row.passwordHash)).toBe(false);
      expect(
        opened
          .select()
          .from(auditLog)
          .all()
          .map((e) => [e.action, e.actorName]),
      ).toEqual([
        ['user.created', 'Command line'],
        ['user.password_reset', 'Command line'],
      ]);
    } finally {
      sqlite.close();
    }
  });

  it('fails with a clear message and a non-zero exit code on bad input', {
    timeout: 180_000,
  }, async () => {
    const [badPhone, missing, unknownFlag, unknownLogin, badConfig, empty] = await Promise.all([
      cli(freshDb(), ['create-owner', '--name', 'Asha Verma', '--phone', '12345']),
      cli(freshDb(), ['create-owner', '--name', 'Asha Verma']),
      cli(freshDb(), ['reset-password', '--bogus']),
      cli(freshDb(), ['reset-password', '0000000000']),
      cli(freshDb(), ['list-users'], { PORT: 'not-a-port' }),
      cli(freshDb(), ['list-users']),
    ]);

    expect(badPhone.code).toBe(1);
    expect(badPhone.stderr).toContain('phone: Enter a 10-digit mobile number');
    expect(badPhone.stdout).toBe('');
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('Both --name and --phone are required');
    expect(unknownFlag.code).toBe(1);
    expect(unknownFlag.stderr).toContain('--bogus');
    expect(unknownLogin.code).toBe(1);
    expect(unknownLogin.stderr).toContain('No user has the login ID "0000000000"');
    expect(badConfig.code).toBe(1);
    expect(badConfig.stderr).toContain('Invalid environment configuration');
    // An empty database is not an error: the CLI creates and migrates it first.
    expect(empty.code).toBe(0);
    expect(empty.stdout).toContain('No users yet');
  });

  it('prints usage for unknown commands (non-zero) and for help (zero)', {
    timeout: 180_000,
  }, async () => {
    const [unknown, prototypeKey, help] = await Promise.all([
      cli(freshDb(), ['frobnicate']),
      cli(freshDb(), ['constructor']),
      cli(freshDb(), ['--help']),
    ]);
    for (const result of [unknown, prototypeKey]) {
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('Unknown command');
      expect(result.stderr).toMatch(/create-owner[\s\S]*reset-password[\s\S]*list-users/);
    }
    expect(unknown.stderr).toContain('Unknown command: frobnicate');
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('Usage:');
  });
});
