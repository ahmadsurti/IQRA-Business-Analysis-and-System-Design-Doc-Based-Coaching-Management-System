import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { auditLog, institute, students } from '../src/db/schema';
import { formatAdmissionNo, nextSequence } from '../src/lib/sequences';
import { getInstitute } from '../src/modules/institute/service';
import { createTestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

const VALID = {
  name: 'IQRA Tuition Centre',
  tagline: 'Learn with care',
  phone: '98765 43210',
  address: '12 Main Road',
  receiptPrefix: 'iqra',
  admissionPrefix: 'iq',
  feeDueDay: 7,
  upiId: 'iqra@upi',
};

const instituteAudits = (ctx: ReturnType<typeof createTestContext>) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, 'institute.updated')).all();

describe('GET /institute/public', () => {
  it('works without a cookie and returns only the name and tagline', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    await ctx.http(owner.cookie).put('/api/institute', VALID);

    const res = await ctx.http().get('/api/institute/public');
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ name: 'IQRA Tuition Centre', tagline: 'Learn with care' });
    expect(res.headers.get('set-cookie')).toBeNull();
    // Phone, address, UPI id and prefixes must never reach a signed-out visitor.
    expect(JSON.stringify(res.json)).not.toMatch(/9876543210|Main Road|iqra@upi|feeDueDay/);
  });

  it('returns a null tagline before one is set', async () => {
    const ctx = createTestContext();
    expect((await ctx.http().get('/api/institute/public')).json).toEqual({
      name: 'IQRA',
      tagline: null,
    });
  });
});

describe('GET /institute', () => {
  it('refuses signed-out callers', async () => {
    const ctx = createTestContext();
    expect((await ctx.http().get('/api/institute')).status).toBe(401);
  });

  it('returns the full InstituteInfo to owner, staff and family', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const staff = await seedStaff(ctx);
    const student = await seedStudent(ctx, seedBatch(ctx).id);
    const expected = {
      name: 'IQRA',
      tagline: null,
      phone: null,
      address: null,
      receiptPrefix: 'IQRA',
      admissionPrefix: 'IQ',
      feeDueDay: 5,
      upiId: null,
    };
    for (const cookie of [owner.cookie, staff.cookie, student.family.cookie]) {
      const res = await ctx.http(cookie).get('/api/institute');
      expect(res.status).toBe(200);
      expect(res.json).toEqual(expected);
    }
  });
});

describe('PUT /institute', () => {
  it('saves, normalises and returns the institute', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const res = await ctx.http(owner.cookie).put('/api/institute', {
      ...VALID,
      tagline: '  ',
      address: '',
    });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({
      name: 'IQRA Tuition Centre',
      tagline: null,
      phone: '9876543210',
      address: null,
      receiptPrefix: 'IQRA',
      admissionPrefix: 'IQ',
      feeDueDay: 7,
      upiId: 'iqra@upi',
    });
    expect((await ctx.http(owner.cookie).get('/api/institute')).json).toEqual(res.json);
    expect(getInstitute(ctx.db)).toEqual(res.json);
  });

  it('audits the before and after of only the fields that changed', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const http = ctx.http(owner.cookie);
    await http.put('/api/institute', VALID);
    await http.put('/api/institute', { ...VALID, name: 'IQRA Classes', feeDueDay: 10 });

    const entries = instituteAudits(ctx);
    expect(entries).toHaveLength(2);
    const second = entries.find(
      (e) => e.summary.includes('feeDueDay') && !e.summary.includes('phone'),
    )!;
    expect(second.actorId).toBe(owner.id);
    expect(second.actorName).toBe('Olivia Owner');
    expect(second.entity).toBe('institute');
    expect(JSON.parse(second.details!)).toEqual({
      before: { name: 'IQRA Tuition Centre', feeDueDay: 7 },
      after: { name: 'IQRA Classes', feeDueDay: 10 },
    });
  });

  it('writes nothing when nothing changed', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const http = ctx.http(owner.cookie);
    await http.put('/api/institute', VALID);
    const before = ctx.db.select().from(institute).get()!;
    ctx.setNow('2026-12-20T06:30:00Z');

    const again = await http.put('/api/institute', VALID);
    expect(again.status).toBe(200);
    expect(instituteAudits(ctx)).toHaveLength(1);
    expect(ctx.db.select().from(institute).get()!.updatedAt).toBe(before.updatedAt);
  });

  it('stamps updatedAt from the app clock', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    ctx.setNow('2026-12-15T09:00:00Z');
    await ctx.http(owner.cookie).put('/api/institute', VALID);
    expect(ctx.db.select().from(institute).get()!.updatedAt).toBe('2026-12-15T09:00:00.000Z');
  });

  it('only affects numbers issued after a prefix change', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const student = await seedStudent(ctx, seedBatch(ctx).id, { admissionNo: 'IQ0001' });

    await ctx.http(owner.cookie).put('/api/institute', {
      ...VALID,
      admissionPrefix: 'XY',
      receiptPrefix: 'RCT',
    });

    const stored = ctx.db.select().from(students).where(eq(students.id, student.id)).get()!;
    expect(stored.admissionNo).toBe('IQ0001');
    const { admissionPrefix, receiptPrefix } = getInstitute(ctx.db);
    expect(formatAdmissionNo(admissionPrefix, nextSequence(ctx.db, 'admission'))).toBe('XY0001');
    expect(receiptPrefix).toBe('RCT');
    // The family login for the old number keeps working.
    const login = await ctx
      .http()
      .post('/api/auth/login', { loginId: 'IQ0001', password: student.family.password });
    expect(login.status).toBe(200);
  });

  it.each([
    ['a name that is too short', { name: 'A' }, 'name'],
    ['a name that is too long', { name: 'x'.repeat(81) }, 'name'],
    ['a receipt prefix with symbols', { receiptPrefix: 'IQ-RA' }, 'receiptPrefix'],
    ['a receipt prefix that is too short', { receiptPrefix: 'I' }, 'receiptPrefix'],
    ['an admission prefix with digits', { admissionPrefix: 'IQ1' }, 'admissionPrefix'],
    ['an admission prefix that is too long', { admissionPrefix: 'ABCDE' }, 'admissionPrefix'],
    ['a due day of 0', { feeDueDay: 0 }, 'feeDueDay'],
    ['a due day of 29', { feeDueDay: 29 }, 'feeDueDay'],
    ['a fractional due day', { feeDueDay: 5.5 }, 'feeDueDay'],
    ['a due day sent as text', { feeDueDay: '5' }, 'feeDueDay'],
    ['a phone that is not a mobile number', { phone: '12345' }, 'phone'],
    ['a tagline that is too long', { tagline: 'x'.repeat(121) }, 'tagline'],
  ])('rejects %s with 422 and changes nothing', async (_label, override, field) => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const http = ctx.http(owner.cookie);
    const before = (await http.get('/api/institute')).json;

    const res = await http.put('/api/institute', { ...VALID, ...override });
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('VALIDATION');
    expect(res.json.error.fields[field]).toBeTruthy();
    expect((await http.get('/api/institute')).json).toEqual(before);
    expect(instituteAudits(ctx)).toHaveLength(0);
  });

  it('rejects a body that leaves required fields out', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    const res = await ctx.http(owner.cookie).put('/api/institute', { name: 'Only a name' });
    expect(res.status).toBe(422);
    expect(Object.keys(res.json.error.fields)).toEqual(
      expect.arrayContaining(['receiptPrefix', 'admissionPrefix', 'feeDueDay']),
    );
  });

  it('refuses signed-out callers, staff and family', async () => {
    const ctx = createTestContext();
    await seedOwner(ctx);
    const staff = await seedStaff(ctx);
    const student = await seedStudent(ctx, seedBatch(ctx).id);

    expect((await ctx.http().put('/api/institute', VALID)).status).toBe(401);
    expect((await ctx.http(staff.cookie).put('/api/institute', VALID)).status).toBe(403);
    expect((await ctx.http(student.family.cookie).put('/api/institute', VALID)).status).toBe(403);
    expect(getInstitute(ctx.db).name).toBe('IQRA');
    expect(instituteAudits(ctx)).toHaveLength(0);
  });

  it('rolls the change back when the audit entry cannot be written', async () => {
    const ctx = createTestContext();
    const owner = await seedOwner(ctx);
    ctx.sqlite.exec(
      `CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log
       WHEN NEW.action = 'institute.updated'
       BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`,
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await ctx.http(owner.cookie).put('/api/institute', VALID);
    logged.mockRestore();
    expect(res.status).toBe(500);
    expect(getInstitute(ctx.db).name).toBe('IQRA');
  });
});
