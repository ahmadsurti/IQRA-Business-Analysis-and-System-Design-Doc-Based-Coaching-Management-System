import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client';
import { runMigrations } from '../src/db/migrate';
import { auditLog, feeCharges, payments } from '../src/db/schema';
import { audit } from '../src/lib/audit';
import { generateTempPassword, hashPassword, verifyPassword } from '../src/lib/crypto';
import { newId } from '../src/lib/ids';
import { formatAdmissionNo, formatReceiptNo, nextSequence } from '../src/lib/sequences';
import { createTestContext } from './helpers';
import { seedBatch, seedStudent } from './seed';

describe('database invariants', () => {
  it('migrations are idempotent and seed the singleton rows', () => {
    const { db, sqlite } = openDatabase(':memory:');
    expect(runMigrations(db, sqlite)).toBeGreaterThan(0);
    expect(runMigrations(db, sqlite)).toBe(0);
    expect(sqlite.prepare('SELECT count(*) c FROM counters').get()).toEqual({ c: 2 });
    expect(sqlite.prepare('SELECT name FROM institute WHERE id = 1').get()).toEqual({
      name: 'IQRA',
    });
    expect(() =>
      sqlite.prepare("INSERT INTO institute (id, name) VALUES (2, 'x')").run(),
    ).toThrow();
  });

  it('sequences are gap-free: a rolled-back transaction gives its number back', () => {
    const ctx = createTestContext();
    expect(nextSequence(ctx.db, 'receipt')).toBe(1);
    expect(() =>
      ctx.db.transaction((tx) => {
        expect(nextSequence(tx, 'receipt')).toBe(2);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(nextSequence(ctx.db, 'receipt')).toBe(2);
    expect(formatAdmissionNo('IQ', 42)).toBe('IQ0042');
    expect(formatReceiptNo('IQRA', 7)).toBe('IQRA-00007');
  });

  it('payments cannot be edited or deleted, only voided once', async () => {
    const ctx = createTestContext();
    const b = seedBatch(ctx);
    const s = await seedStudent(ctx, b.id);
    const id = newId();
    ctx.db
      .insert(payments)
      .values({
        id,
        receiptNo: 'R-1',
        studentId: s.id,
        amount: 100,
        paidOn: '2026-12-14',
        mode: 'cash',
      })
      .run();
    expect(() =>
      ctx.db.update(payments).set({ amount: 999 }).where(eq(payments.id, id)).run(),
    ).toThrow(/immutable/);
    expect(() => ctx.db.delete(payments).where(eq(payments.id, id)).run()).toThrow(/append-only/);
    ctx.db
      .update(payments)
      .set({ voidedAt: '2026-12-14T00:00:00Z', voidReason: 'typo' })
      .where(eq(payments.id, id))
      .run();
    expect(() =>
      ctx.db
        .update(payments)
        .set({ voidReason: 'changed my mind' })
        .where(eq(payments.id, id))
        .run(),
    ).toThrow(/immutable/);
    expect(() =>
      ctx.db
        .insert(payments)
        .values({
          id: newId(),
          receiptNo: 'R-2',
          studentId: s.id,
          amount: 0,
          paidOn: '2026-12-14',
          mode: 'cash',
        })
        .run(),
    ).toThrow(); // CHECK amount > 0
    expect(() =>
      ctx.db
        .insert(payments)
        .values({
          id: newId(),
          receiptNo: 'R-1',
          studentId: s.id,
          amount: 5,
          paidOn: '2026-12-14',
          mode: 'cash',
        })
        .run(),
    ).toThrow(); // UNIQUE receipt_no
  });

  it('fee charges and the audit log are append-only too', async () => {
    const ctx = createTestContext();
    const b = seedBatch(ctx);
    const s = await seedStudent(ctx, b.id);
    const yearId = ctx.sqlite.prepare('SELECT id FROM academic_years').get() as { id: string };
    const id = newId();
    ctx.db
      .insert(feeCharges)
      .values({
        id,
        studentId: s.id,
        academicYearId: yearId.id,
        period: '2026-12',
        label: 'Dec 2026',
        amount: 150000,
        dueOn: '2026-12-05',
      })
      .run();
    expect(() =>
      ctx.db.update(feeCharges).set({ amount: 1 }).where(eq(feeCharges.id, id)).run(),
    ).toThrow(/immutable/);
    expect(() => ctx.db.delete(feeCharges).where(eq(feeCharges.id, id)).run()).toThrow(
      /append-only/,
    );

    audit(ctx.db, { id: null, name: 'System' }, { action: 't', entity: 'x', summary: 'hello' });
    expect(() => ctx.db.update(auditLog).set({ summary: 'tampered' }).run()).toThrow(/append-only/);
    expect(() => ctx.db.delete(auditLog).run()).toThrow(/append-only/);
  });

  it('ids are unique and time-sortable', () => {
    const a = newId(1_000_000);
    const b = newId(2_000_000);
    expect(a).toHaveLength(26);
    expect(a < b).toBe(true);
    expect(new Set(Array.from({ length: 1000 }, () => newId())).size).toBe(1000);
  });

  it('passwords hash with scrypt and verify; temp passwords are readable', async () => {
    const h = await hashPassword('correct horse');
    expect(await verifyPassword('correct horse', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
    expect(generateTempPassword()).toMatch(/^[a-hjkmnp-z2-9]{8}$/);
  });
});
