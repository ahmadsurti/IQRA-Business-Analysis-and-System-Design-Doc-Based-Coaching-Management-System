import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  academicYears,
  auditLog,
  counters,
  enrollments,
  feeCharges,
  feePlans,
  payments,
  students,
} from '../src/db/schema';
import { newId } from '../src/lib/ids';
import { findCurrentYear } from '../src/modules/academics/current-year';
import { setFeePlan } from '../src/modules/fees/plan';
import { outstandingByStudent } from '../src/modules/fees/service';
import { createTestContext, type TestContext } from './helpers';
import { seedBatch, seedOwner, seedStaff, seedStudent } from './seed';

/*
 * Default test clock: Monday 14 Dec 2026, 12:00 IST. Academic year 2026-27 (Apr 2026 - Mar 2027),
 * fees due on the 5th. A plan "from 2026-10" at 150000 paise therefore has Oct, Nov and Dec due
 * (all overdue) and Jan - Mar still in the future.
 */
const FEE = 150000;
const TODAY = '2026-12-14';

async function world() {
  const ctx = createTestContext();
  const owner = await seedOwner(ctx);
  const staff = await seedStaff(ctx);
  const batch = seedBatch(ctx);
  return { ctx, owner, staff, batch, http: ctx.http(owner.cookie) };
}
type World = Awaited<ReturnType<typeof world>>;

const yearId = (ctx: TestContext) => findCurrentYear(ctx.db)!.id;

function givePlan(w: World, studentId: string, monthlyFee = FEE, effectiveFrom = '2026-10') {
  w.ctx.db.transaction((tx) =>
    setFeePlan(tx, {
      studentId,
      academicYearId: yearId(w.ctx),
      monthlyFee,
      effectiveFrom,
      actorId: w.owner.id,
    }),
  );
}

async function studentWithPlan(
  w: World,
  name: string,
  monthlyFee = FEE,
  effectiveFrom = '2026-10',
) {
  const s = await seedStudent(w.ctx, w.batch.id, { name });
  givePlan(w, s.id, monthlyFee, effectiveFrom);
  return s;
}

const pay = (w: World, studentId: string, amount: number, extra: Record<string, unknown> = {}) =>
  w.http.post('/api/payments', { studentId, amount, paidOn: TODAY, mode: 'cash', ...extra });

const statementOf = async (w: World, studentId: string) => {
  const res = await w.http.get(`/api/students/${studentId}/fees`);
  expect(res.status).toBe(200);
  return res.json;
};

const auditRows = (ctx: TestContext, action: string) =>
  ctx.db.select().from(auditLog).where(eq(auditLog.action, action)).all();

const counts = (ctx: TestContext) => ({
  payments: ctx.db.select().from(payments).all().length,
  charges: ctx.db.select().from(feeCharges).all().length,
  plans: ctx.db.select().from(feePlans).all().length,
  audit: ctx.db.select().from(auditLog).all().length,
});

const monthLabels = (lines: { label: string }[]) => lines.map((l) => l.label);

afterEach(() => vi.restoreAllMocks());

// ------------------------------------------------------------------------------------------
describe('setFeePlan', () => {
  it('creates the plan and one charge per month from the effective month to year end', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    givePlan(w, s.id);
    const st = await statementOf(w, s.id);

    expect(st.plan).toEqual({
      id: expect.any(String),
      academicYearId: yearId(w.ctx),
      academicYearLabel: '2026-27',
      monthlyFee: FEE,
      firstPeriod: '2026-10',
      lastPeriod: '2027-03',
    });
    expect(st.lines.map((l: any) => [l.label, l.period, l.dueOn, l.amount])).toEqual([
      ['Oct 2026', '2026-10', '2026-10-05', FEE],
      ['Nov 2026', '2026-11', '2026-11-05', FEE],
      ['Dec 2026', '2026-12', '2026-12-05', FEE],
      ['Jan 2027', '2027-01', '2027-01-05', FEE],
      ['Feb 2027', '2027-02', '2027-02-05', FEE],
      ['Mar 2027', '2027-03', '2027-03-05', FEE],
    ]);
    expect(st.summary).toMatchObject({
      totalCharged: 6 * FEE,
      dueToDate: 3 * FEE,
      paid: 0,
      outstanding: 3 * FEE,
      advance: 0,
      paidThrough: null,
      overdueMonths: 3,
      oldestOverdueOn: '2026-10-05',
    });
    expect(
      w.ctx.db
        .select()
        .from(feeCharges)
        .all()
        .every((c) => c.createdBy === w.owner.id),
    ).toBe(true);
  });

  it('uses the institute fee due day', async () => {
    const w = await world();
    w.ctx.sqlite.prepare('UPDATE institute SET fee_due_day = 10').run();
    const s = await seedStudent(w.ctx, w.batch.id);
    givePlan(w, s.id, FEE, '2027-02');
    const st = await statementOf(w, s.id);
    expect(st.lines.map((l: any) => l.dueOn)).toEqual(['2027-02-10', '2027-03-10']);
  });

  it('a monthly fee of 0 records the plan but issues no charges', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    givePlan(w, s.id, 0);
    const st = await statementOf(w, s.id);
    expect(st.plan.monthlyFee).toBe(0);
    expect(st.lines).toEqual([]);
    expect(st.summary.totalCharged).toBe(0);
  });

  it('is idempotent: the same call twice changes nothing and audits once', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    givePlan(w, s.id);
    const before = counts(w.ctx);
    const ids = w.ctx.db.select({ id: feeCharges.id }).from(feeCharges).all();
    givePlan(w, s.id);
    expect(counts(w.ctx)).toEqual(before);
    expect(w.ctx.db.select({ id: feeCharges.id }).from(feeCharges).all()).toEqual(ids);
    expect(auditRows(w.ctx, 'fee.plan_set')).toHaveLength(1);
  });

  it('is part of the caller transaction: a rollback leaves no plan and no charges', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    expect(() =>
      w.ctx.db.transaction((tx) => {
        setFeePlan(tx, {
          studentId: s.id,
          academicYearId: yearId(w.ctx),
          monthlyFee: FEE,
          effectiveFrom: '2026-10',
          actorId: w.owner.id,
        });
        throw new Error('student creation failed later');
      }),
    ).toThrow('student creation failed later');
    expect(counts(w.ctx)).toEqual({ payments: 0, charges: 0, plans: 0, audit: 0 });
  });

  it('audits the old and new fee and the effective month', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    givePlan(w, s.id, FEE, '2026-10');
    givePlan(w, s.id, 200000, '2026-11');
    const rows = auditRows(w.ctx, 'fee.plan_set');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      actorId: w.owner.id,
      actorName: 'Olivia Owner',
      entity: 'fee_plan',
    });
    expect(JSON.parse(rows[0]!.details!)).toMatchObject({
      studentId: s.id,
      oldFee: null,
      newFee: FEE,
      effectiveFrom: '2026-10',
    });
    expect(JSON.parse(rows[1]!.details!)).toMatchObject({
      oldFee: FEE,
      newFee: 200000,
      effectiveFrom: '2026-11',
      chargesVoided: 5,
      chargesIssued: 5,
    });
    expect(rows[1]!.summary).toContain('₹1,500 to ₹2,000');
  });
});

// ------------------------------------------------------------------------------------------
describe('PUT /students/:id/fee-plan', () => {
  const put = (w: World, studentId: string, body: unknown) =>
    w.http.put(`/api/students/${studentId}/fee-plan`, body);

  it('mid-year change re-issues unpaid future months and leaves paid ones alone', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, FEE); // October is paid
    const res = await put(w, s.id, { monthlyFee: 200000, effectiveFrom: '2026-11' });
    expect(res.status).toBe(200);
    const st = res.json;

    expect(st.lines.map((l: any) => [l.label, l.amount, l.status])).toEqual([
      ['Oct 2026', FEE, 'paid'],
      ['Nov 2026', 200000, 'unpaid'],
      ['Dec 2026', 200000, 'unpaid'],
      ['Jan 2027', 200000, 'unpaid'],
      ['Feb 2027', 200000, 'unpaid'],
      ['Mar 2027', 200000, 'unpaid'],
    ]);
    expect(st.voidedCharges).toHaveLength(5);
    for (const v of st.voidedCharges) {
      expect(v).toMatchObject({ amount: FEE, voidReason: 'Fee changed to ₹2,000' });
    }
    expect(st.plan).toMatchObject({ monthlyFee: 200000, firstPeriod: '2026-10' });
    expect(st.summary).toMatchObject({
      totalCharged: FEE + 5 * 200000,
      dueToDate: FEE + 2 * 200000,
      paid: FEE,
      outstanding: 2 * 200000,
      paidThrough: '2026-10',
      overdueMonths: 2,
    });
  });

  it('is idempotent: repeating the change does not churn charges or the audit log', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, FEE);
    const first = (await put(w, s.id, { monthlyFee: 200000, effectiveFrom: '2026-11' })).json;
    const before = counts(w.ctx);
    const second = (await put(w, s.id, { monthlyFee: 200000, effectiveFrom: '2026-11' })).json;
    expect(second.lines).toEqual(first.lines);
    expect(second.voidedCharges).toEqual(first.voidedCharges);
    expect(counts(w.ctx)).toEqual(before);
    expect(auditRows(w.ctx, 'fee.plan_set')).toHaveLength(2); // created + changed
  });

  it('keeps months that were prepaid at the price they were paid at', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, 3 * FEE); // Oct, Nov, Dec
    const st = (await put(w, s.id, { monthlyFee: 200000, effectiveFrom: '2026-10' })).json;
    expect(st.lines.map((l: any) => [l.label, l.amount, l.status])).toEqual([
      ['Oct 2026', FEE, 'paid'],
      ['Nov 2026', FEE, 'paid'],
      ['Dec 2026', FEE, 'paid'],
      ['Jan 2027', 200000, 'unpaid'],
      ['Feb 2027', 200000, 'unpaid'],
      ['Mar 2027', 200000, 'unpaid'],
    ]);
    expect(st.voidedCharges).toHaveLength(3);
    expect(st.summary).toMatchObject({ outstanding: 0, paidThrough: '2026-12' });
  });

  it('re-issues a part-paid month; the money paid so far carries over', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, 100000);
    const st = (await put(w, s.id, { monthlyFee: 200000, effectiveFrom: '2026-10' })).json;
    expect(st.voidedCharges).toHaveLength(6);
    expect(st.lines[0]).toMatchObject({
      label: 'Oct 2026',
      amount: 200000,
      paid: 100000,
      remaining: 100000,
      status: 'partial',
    });
    expect(st.summary).toMatchObject({ totalCharged: 1200000, outstanding: 600000 - 100000 });
    // The receipt keeps describing what it covered when it was issued.
    expect(st.payments[0].allocation).toEqual([{ label: 'Oct 2026 (part)', amount: 100000 }]);
  });

  it('a lower fee re-issues unpaid months and can finish a part-paid one', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, 200000); // Oct paid, Nov part (50000)
    const st = (await put(w, s.id, { monthlyFee: 100000, effectiveFrom: '2026-10' })).json;
    expect(st.lines.map((l: any) => [l.label, l.amount, l.paid])).toEqual([
      ['Oct 2026', FEE, FEE], // fully paid: keeps the old price
      ['Nov 2026', 100000, 50000],
      ['Dec 2026', 100000, 0],
      ['Jan 2027', 100000, 0],
      ['Feb 2027', 100000, 0],
      ['Mar 2027', 100000, 0],
    ]);
  });

  it('a fee of 0 voids the unpaid months and issues nothing; raising it again re-issues', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, FEE);
    const zero = (await put(w, s.id, { monthlyFee: 0, effectiveFrom: '2026-11' })).json;
    expect(monthLabels(zero.lines)).toEqual(['Oct 2026']);
    expect(zero.voidedCharges).toHaveLength(5);
    expect(zero.plan.monthlyFee).toBe(0);
    expect(zero.summary.outstanding).toBe(0);

    const again = (await put(w, s.id, { monthlyFee: FEE, effectiveFrom: '2026-11' })).json;
    expect(again.lines).toHaveLength(6);
    expect(again.voidedCharges).toHaveLength(5);
  });

  it('creates a plan for a student who has none, clamping the start into the academic year', async () => {
    const w = await world();
    const early = await seedStudent(w.ctx, w.batch.id);
    const late = await seedStudent(w.ctx, w.batch.id);

    const a = (await put(w, early.id, { monthlyFee: FEE, effectiveFrom: '2025-01' })).json;
    expect(a.plan).toMatchObject({ firstPeriod: '2026-04', lastPeriod: '2027-03' });
    expect(a.lines).toHaveLength(12);
    expect(a.lines[0].label).toBe('Apr 2026');

    const b = (await put(w, late.id, { monthlyFee: FEE, effectiveFrom: '2030-06' })).json;
    expect(b.plan).toMatchObject({ firstPeriod: '2027-03', lastPeriod: '2027-03' });
    expect(monthLabels(b.lines)).toEqual(['Mar 2027']);
  });

  it('backdating issues the earlier months and widens the plan, leaving later charges alone', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const before = (await statementOf(w, s.id)).lines.map((l: any) => l.chargeId);
    const st = (await put(w, s.id, { monthlyFee: FEE, effectiveFrom: '2026-08' })).json;
    expect(st.plan.firstPeriod).toBe('2026-08');
    expect(monthLabels(st.lines).slice(0, 2)).toEqual(['Aug 2026', 'Sep 2026']);
    expect(st.lines.slice(2).map((l: any) => l.chargeId)).toEqual(before);
  });

  it('can plan another academic year; the statement shows the current year plan only', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    const next = newId();
    w.ctx.db
      .insert(academicYears)
      .values({ id: next, label: '2027-28', startsOn: '2027-04-01', endsOn: '2028-03-31' })
      .run();
    const st = (
      await put(w, s.id, { monthlyFee: FEE, effectiveFrom: '2027-04', academicYearId: next })
    ).json;
    expect(st.plan).toBeNull(); // the current year (2026-27) has no plan
    expect(st.lines).toHaveLength(12);
    expect(st.lines[0].label).toBe('Apr 2027');
    expect(st.summary).toMatchObject({ totalCharged: 12 * FEE, dueToDate: 0, outstanding: 0 });
    expect(w.ctx.db.select().from(feePlans).get()).toMatchObject({
      academicYearId: next,
      lastPeriod: '2028-03',
    });
  });

  it('rejects bad input and unknown ids', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    const bad = [
      {},
      { monthlyFee: FEE },
      { effectiveFrom: '2026-10' },
      { monthlyFee: -1, effectiveFrom: '2026-10' },
      { monthlyFee: 1500.5, effectiveFrom: '2026-10' },
      { monthlyFee: FEE, effectiveFrom: '2026-13' },
      { monthlyFee: FEE, effectiveFrom: '2026-1' },
      { monthlyFee: FEE, effectiveFrom: '2026-10-01' },
    ];
    for (const body of bad) {
      expect((await put(w, s.id, body)).status).toBe(422);
    }
    expect((await put(w, 'nope', { monthlyFee: FEE, effectiveFrom: '2026-10' })).status).toBe(404);
    const unknownYear = await put(w, s.id, {
      monthlyFee: FEE,
      effectiveFrom: '2026-10',
      academicYearId: 'nope',
    });
    expect(unknownYear.status).toBe(404);
    expect(counts(w.ctx)).toMatchObject({ plans: 0, charges: 0 });
  });
});

// ------------------------------------------------------------------------------------------
describe('recording payments', () => {
  it('records a payment with an exact allocation, receipt number and summary', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const res = await pay(w, s.id, FEE, { reference: 'UPI-8841', note: 'Oct fee', mode: 'upi' });
    expect(res.status).toBe(201);
    expect(res.json.payment).toEqual({
      id: expect.any(String),
      receiptNo: 'IQRA-00001',
      studentId: s.id,
      studentName: 'Asha',
      admissionNo: s.admissionNo,
      amount: FEE,
      paidOn: TODAY,
      mode: 'upi',
      reference: 'UPI-8841',
      note: 'Oct fee',
      allocation: [{ label: 'Oct 2026', amount: FEE }],
      createdAt: '2026-12-14T06:30:00.000Z',
      createdByName: 'Olivia Owner',
      voided: false,
      voidedAt: null,
      voidReason: null,
    });
    expect(res.json.summary).toMatchObject({
      paid: FEE,
      outstanding: 2 * FEE,
      advance: 0,
      paidThrough: '2026-10',
      overdueMonths: 2,
      nextDue: { dueOn: '2026-11-05', label: 'Nov 2026', remaining: FEE },
    });

    const row = w.ctx.db.select().from(payments).get()!;
    expect(row).toMatchObject({ createdBy: w.owner.id, amount: FEE, voidedAt: null });
    expect(JSON.parse(row.allocation)).toEqual([{ label: 'Oct 2026', amount: FEE }]);
    expect((await w.http.get(`/api/payments/${res.json.payment.id}`)).json).toEqual(
      res.json.payment,
    );
  });

  it('a monthly payer who pays each month ends up paid through December', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    for (const paidOn of ['2026-10-05', '2026-11-05', '2026-12-05']) {
      expect((await pay(w, s.id, FEE, { paidOn })).status).toBe(201);
    }
    const st = await statementOf(w, s.id);
    expect(st.summary).toMatchObject({
      paid: 3 * FEE,
      outstanding: 0,
      advance: 0,
      paidThrough: '2026-12',
      overdueMonths: 0,
      oldestOverdueOn: null,
      nextDue: { label: 'Jan 2027', remaining: FEE },
    });
    expect(st.payments.map((p: any) => [p.receiptNo, p.allocation])).toEqual([
      ['IQRA-00003', [{ label: 'Dec 2026', amount: FEE }]],
      ['IQRA-00002', [{ label: 'Nov 2026', amount: FEE }]],
      ['IQRA-00001', [{ label: 'Oct 2026', amount: FEE }]],
    ]);
  });

  it('a three-month lump sum clears everything due and shows the next month', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const res = await pay(w, s.id, 3 * FEE);
    expect(res.json.payment.allocation).toEqual([
      { label: 'Oct 2026', amount: FEE },
      { label: 'Nov 2026', amount: FEE },
      { label: 'Dec 2026', amount: FEE },
    ]);
    expect(res.json.summary).toMatchObject({
      outstanding: 0,
      advance: 0,
      paidThrough: '2026-12',
      overdueMonths: 0,
      nextDue: { dueOn: '2027-01-05', label: 'Jan 2027', remaining: FEE },
    });
  });

  it('paying the whole year up front puts the future months in advance', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha', FEE, '2026-04'); // Apr 2026 - Mar 2027
    const res = await pay(w, s.id, 12 * FEE);
    expect(res.json.payment.allocation).toHaveLength(12);
    expect(res.json.payment.allocation.every((a: any) => a.amount === FEE)).toBe(true);
    expect(res.json.summary).toEqual({
      totalCharged: 12 * FEE,
      dueToDate: 9 * FEE, // Apr - Dec
      paid: 12 * FEE,
      outstanding: 0,
      advance: 3 * FEE, // Jan - Mar
      paidThrough: '2027-03',
      overdueMonths: 0,
      oldestOverdueOn: null,
      nextDue: null,
    });
  });

  it('records a partial payment, then completes the month with the next one', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const first = await pay(w, s.id, 100000);
    expect(first.json.payment.allocation).toEqual([{ label: 'Oct 2026 (part)', amount: 100000 }]);
    expect(first.json.summary).toMatchObject({
      outstanding: 3 * FEE - 100000,
      paidThrough: null,
      nextDue: { label: 'Oct 2026', remaining: 50000 },
    });
    const second = await pay(w, s.id, 50000);
    expect(second.json.payment.allocation).toEqual([{ label: 'Oct 2026', amount: 50000 }]);
    expect(second.json.summary).toMatchObject({ paidThrough: '2026-10', outstanding: 2 * FEE });
  });

  it('money beyond every charge is recorded as advance', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha'); // 6 charges = 900000
    const res = await pay(w, s.id, 1000000);
    expect(res.json.payment.allocation).toEqual([
      ...['Oct 2026', 'Nov 2026', 'Dec 2026', 'Jan 2027', 'Feb 2027', 'Mar 2027'].map((label) => ({
        label,
        amount: FEE,
      })),
      { label: 'Advance (not yet billed)', amount: 100000 },
    ]);
    expect(res.json.summary).toMatchObject({
      totalCharged: 900000,
      outstanding: 0,
      advance: 1000000 - 3 * FEE,
      paidThrough: '2027-03',
      nextDue: null,
    });
  });

  it('a student with no charges can still pay; it is all advance', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    const res = await pay(w, s.id, 70000);
    expect(res.status).toBe(201);
    expect(res.json.payment.allocation).toEqual([
      { label: 'Advance (not yet billed)', amount: 70000 },
    ]);
    expect(res.json.summary).toMatchObject({ outstanding: 0, advance: 70000, paidThrough: null });
  });

  it('settles one-off charges by due date alongside monthly fees', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const added = await w.http.post(`/api/students/${s.id}/charges`, {
      label: 'Books',
      amount: 50000,
      dueOn: '2026-12-01',
    });
    expect(added.status).toBe(200);
    const res = await pay(w, s.id, 400000);
    expect(res.json.payment.allocation).toEqual([
      { label: 'Oct 2026', amount: FEE },
      { label: 'Nov 2026', amount: FEE },
      { label: 'Books', amount: 50000 },
      { label: 'Dec 2026 (part)', amount: 50000 },
    ]);
    expect(res.json.summary).toMatchObject({ paidThrough: '2026-11', outstanding: 100000 });
  });

  it('takes payments from any payment mode; the receipt is the same shape', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    for (const [i, mode] of ['cash', 'upi', 'bank', 'cheque', 'other'].entries()) {
      const res = await pay(w, s.id, 2000 + i * 1000, { mode });
      expect(res.status).toBe(201);
      expect(res.json.payment.mode).toBe(mode);
    }
  });

  it('uses the institute receipt prefix', async () => {
    const w = await world();
    w.ctx.sqlite.prepare("UPDATE institute SET receipt_prefix = 'NOOR'").run();
    const s = await studentWithPlan(w, 'Asha');
    expect((await pay(w, s.id, FEE)).json.payment.receiptNo).toBe('NOOR-00001');
  });

  it('a student who has left can still settle what they owe', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    w.ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, s.id)).run();
    expect((await pay(w, s.id, FEE)).status).toBe(201);
  });
});

// ------------------------------------------------------------------------------------------
describe('payment validation', () => {
  it('rejects amounts that are zero, negative, fractional, text or absurdly large', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    for (const amount of [0, -100, 1500.5, '1500', null, 1_000_000_001]) {
      const res = await pay(w, s.id, amount as number);
      expect(res.status).toBe(422);
      expect(res.json.error.code).toBe('VALIDATION');
      expect(res.json.error.fields.amount).toBeTruthy();
    }
    expect(counts(w.ctx).payments).toBe(0);
  });

  it('rejects a payment dated in the future', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const res = await pay(w, s.id, FEE, { paidOn: '2026-12-15' });
    expect(res.status).toBe(422);
    expect(res.json.error.code).toBe('VALIDATION');
    expect(res.json.error.fields.paidOn).toMatch(/future/);
  });

  it('judges "today" in IST, not UTC', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    w.ctx.setNow('2026-12-14T19:00:00Z'); // 15 Dec, 00:30 in India
    expect((await pay(w, s.id, FEE, { paidOn: '2026-12-15' })).status).toBe(201);
    expect((await pay(w, s.id, FEE, { paidOn: '2026-12-16' })).status).toBe(422);
  });

  it('allows a date exactly 5 years back but not older', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const old = await pay(w, s.id, FEE, { paidOn: '2021-12-13' });
    expect(old.status).toBe(422);
    expect(old.json.error.fields.paidOn).toMatch(/5 years/);
    expect((await pay(w, s.id, FEE, { paidOn: '2021-12-14' })).status).toBe(201);
  });

  it('rejects malformed dates, modes and missing fields', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const cases: Record<string, unknown>[] = [
      { paidOn: '2026-02-30' },
      { paidOn: '14/12/2026' },
      { paidOn: '' },
      { mode: 'bitcoin' },
      { mode: '' },
      { studentId: '' },
      { reference: 'x'.repeat(61) },
      { note: 'x'.repeat(201) },
    ];
    for (const patch of cases) {
      const res = await w.http.post('/api/payments', {
        studentId: s.id,
        amount: FEE,
        paidOn: TODAY,
        mode: 'cash',
        ...patch,
      });
      expect(res.status, JSON.stringify(patch)).toBe(422);
    }
    expect((await w.http.post('/api/payments', {})).status).toBe(422);
    expect(counts(w.ctx).payments).toBe(0);
  });

  it('answers 404 for an unknown student and records nothing', async () => {
    const w = await world();
    const res = await pay(w, 'no-such-student', FEE);
    expect(res.status).toBe(404);
    expect(counts(w.ctx)).toEqual({ payments: 0, charges: 0, plans: 0, audit: 0 });
    expect(w.ctx.db.select().from(counters).where(eq(counters.name, 'receipt')).get()!.value).toBe(
      0,
    );
  });

  it('trims reference and note, and stores empty ones as null', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const res = await pay(w, s.id, FEE, { reference: '  TXN 9  ', note: '   ' });
    expect(res.json.payment).toMatchObject({ reference: 'TXN 9', note: null });
  });
});

// ------------------------------------------------------------------------------------------
describe('duplicate payment guard', () => {
  it('rejects an identical payment within a minute and names the existing receipt', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    expect((await pay(w, s.id, FEE, { reference: 'T1' })).status).toBe(201);
    const again = await pay(w, s.id, FEE, { reference: 'T1' });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('DUPLICATE_PAYMENT');
    expect(again.json.error.message).toContain('IQRA-00001');
    expect(counts(w.ctx).payments).toBe(1);
    expect(auditRows(w.ctx, 'payment.recorded')).toHaveLength(1);
    // The rejected attempt did not burn a receipt number.
    expect((await pay(w, s.id, 1234)).json.payment.receiptNo).toBe('IQRA-00002');
  });

  it('allows the same payment again once a minute has passed (injected clock)', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    expect((await pay(w, s.id, FEE)).status).toBe(201);
    w.ctx.setNow('2026-12-14T06:30:59Z');
    expect((await pay(w, s.id, FEE)).status).toBe(409);
    w.ctx.setNow('2026-12-14T06:31:01Z');
    expect((await pay(w, s.id, FEE)).status).toBe(201);
  });

  it('treats any difference in amount, date, mode, reference or student as a different payment', async () => {
    const w = await world();
    const a = await studentWithPlan(w, 'Asha');
    const b = await studentWithPlan(w, 'Bilal');
    expect((await pay(w, a.id, FEE, { reference: 'T1' })).status).toBe(201);
    const different = [
      [a.id, { amount: FEE + 1, reference: 'T1' }],
      [a.id, { reference: 'T1', paidOn: '2026-12-13' }],
      [a.id, { reference: 'T1', mode: 'upi' }],
      [a.id, { reference: 'T2' }],
      [a.id, {}], // no reference at all
      [b.id, { reference: 'T1' }],
    ] as const;
    for (const [studentId, patch] of different) {
      const res = await pay(w, studentId, (patch as { amount?: number }).amount ?? FEE, patch);
      expect(res.status, JSON.stringify(patch)).toBe(201);
    }
  });

  it('two payments with no reference are duplicates of each other', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    expect((await pay(w, s.id, FEE)).status).toBe(201);
    expect((await pay(w, s.id, FEE)).json.error.code).toBe('DUPLICATE_PAYMENT');
  });

  it('a voided payment does not block re-entering it', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const first = await pay(w, s.id, FEE);
    await w.http.post(`/api/payments/${first.json.payment.id}/void`, { reason: 'Wrong student' });
    expect((await pay(w, s.id, FEE)).status).toBe(201);
  });
});

// ------------------------------------------------------------------------------------------
describe('receipt numbers', () => {
  it('stay unique and gap-free under 30 concurrent payments', async () => {
    const w = await world();
    const kids = await Promise.all(
      ['A', 'B', 'C', 'D', 'E'].map((n) => studentWithPlan(w, `Kid ${n}`)),
    );
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        pay(w, kids[i % 5]!.id, 10000 + i, { reference: `R${i}` }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual(Array(30).fill(201));

    const numbers = results.map((r) => r.json.payment.receiptNo).sort();
    expect(numbers).toEqual(
      Array.from({ length: 30 }, (_, i) => `IQRA-${String(i + 1).padStart(5, '0')}`),
    );
    expect(w.ctx.db.select().from(counters).where(eq(counters.name, 'receipt')).get()!.value).toBe(
      30,
    );

    // Every allocation was computed against the money already received, so replaying a
    // student's receipts in order reproduces exactly what the ledger says now.
    for (const kid of kids) {
      const st = await statementOf(w, kid.id);
      const covered = new Map<string, number>();
      for (const p of st.payments) {
        expect(p.allocation.reduce((s: number, a: any) => s + a.amount, 0)).toBe(p.amount);
        for (const a of p.allocation) {
          const label = a.label.replace(/ \(part\)$/, '');
          covered.set(label, (covered.get(label) ?? 0) + a.amount);
        }
      }
      for (const line of st.lines) expect(covered.get(line.label) ?? 0).toBe(line.paid);
      expect(covered.has('Advance (not yet billed)')).toBe(false);
    }
  });

  it('give the number back when the payment fails after it was allocated', async () => {
    const w = await world();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = await studentWithPlan(w, 'Asha');
    w.ctx.sqlite.exec(`CREATE TRIGGER boom BEFORE INSERT ON audit_log
      WHEN NEW.action = 'payment.recorded' BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`);

    const failed = await pay(w, s.id, FEE);
    expect(failed.status).toBe(500);
    expect(counts(w.ctx).payments).toBe(0);
    expect(w.ctx.db.select().from(counters).where(eq(counters.name, 'receipt')).get()!.value).toBe(
      0,
    );
    expect(w.ctx.pushes).toHaveLength(0);

    w.ctx.sqlite.exec('DROP TRIGGER boom');
    const ok = await pay(w, s.id, FEE);
    expect(ok.status).toBe(201);
    expect(ok.json.payment.receiptNo).toBe('IQRA-00001');
  });

  it('voids, charges and plan changes are all-or-nothing together with their audit entry', async () => {
    const w = await world();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const s = await studentWithPlan(w, 'Asha');
    const paid = await pay(w, s.id, FEE);
    const chargeId = (await statementOf(w, s.id)).lines[1].chargeId;
    const snapshot = () =>
      JSON.stringify([
        w.ctx.db.select().from(payments).all(),
        w.ctx.db.select().from(feeCharges).all(),
        w.ctx.db.select().from(feePlans).all(),
        w.ctx.db.select().from(auditLog).all(),
      ]);
    const before = snapshot();
    w.ctx.sqlite.exec(`CREATE TRIGGER no_audit BEFORE INSERT ON audit_log
      WHEN NEW.action LIKE 'fee.%' OR NEW.action = 'payment.voided'
      BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END`);

    const attempts = [
      w.http.post(`/api/payments/${paid.json.payment.id}/void`, { reason: 'Mistake' }),
      w.http.post(`/api/charges/${chargeId}/void`, { reason: 'Waived' }),
      w.http.post(`/api/students/${s.id}/charges`, { label: 'Books', amount: 500, dueOn: TODAY }),
      w.http.put(`/api/students/${s.id}/fee-plan`, {
        monthlyFee: 200000,
        effectiveFrom: '2026-11',
      }),
    ];
    for (const attempt of attempts) expect((await attempt).status).toBe(500);
    expect(snapshot()).toBe(before);
  });

  it('are never reused after a void', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const first = await pay(w, s.id, FEE);
    await w.http.post(`/api/payments/${first.json.payment.id}/void`, { reason: 'Entered twice' });
    expect((await pay(w, s.id, FEE)).json.payment.receiptNo).toBe('IQRA-00002');
  });
});

// ------------------------------------------------------------------------------------------
describe('voiding payments', () => {
  it('restores the outstanding balance and keeps the receipt snapshot', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const paid = await pay(w, s.id, 3 * FEE);
    expect((await statementOf(w, s.id)).summary.outstanding).toBe(0);

    w.ctx.setNow('2026-12-14T08:00:00Z');
    const res = await w.http.post(`/api/payments/${paid.json.payment.id}/void`, {
      reason: 'Cheque bounced',
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      id: paid.json.payment.id,
      voided: true,
      voidedAt: '2026-12-14T08:00:00.000Z',
      voidReason: 'Cheque bounced',
      amount: 3 * FEE,
      allocation: paid.json.payment.allocation,
    });

    const st = await statementOf(w, s.id);
    expect(st.summary).toMatchObject({
      paid: 0,
      outstanding: 3 * FEE,
      paidThrough: null,
      overdueMonths: 3,
    });
    expect(st.lines.every((l: any) => l.status === 'unpaid')).toBe(true);
    expect(st.payments).toHaveLength(1);
    expect(st.payments[0]).toMatchObject({ voided: true, voidReason: 'Cheque bounced' });
    expect(w.ctx.db.select().from(payments).get()!.voidedBy).toBe(w.owner.id);
  });

  it('cannot be voided twice', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const paid = await pay(w, s.id, FEE);
    const url = `/api/payments/${paid.json.payment.id}/void`;
    expect((await w.http.post(url, { reason: 'Mistake' })).status).toBe(200);
    const again = await w.http.post(url, { reason: 'Mistake again' });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('ALREADY_VOIDED');
    expect(w.ctx.db.select().from(payments).get()!.voidReason).toBe('Mistake');
    expect(auditRows(w.ctx, 'payment.voided')).toHaveLength(1);
  });

  it('needs a reason and an existing payment', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const paid = await pay(w, s.id, FEE);
    const url = `/api/payments/${paid.json.payment.id}/void`;
    expect((await w.http.post(url, {})).status).toBe(422);
    expect((await w.http.post(url, { reason: 'ab' })).status).toBe(422);
    expect((await w.http.post(url, { reason: 'x'.repeat(201) })).status).toBe(422);
    expect((await w.http.post('/api/payments/nope/void', { reason: 'Mistake' })).status).toBe(404);
    expect(w.ctx.db.select().from(payments).get()!.voidedAt).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------
describe('charges', () => {
  const add = (w: World, studentId: string, body: unknown) =>
    w.http.post(`/api/students/${studentId}/charges`, body);

  it('adds a one-off charge due on its date and returns the new statement', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const res = await add(w, s.id, { label: ' Books ', amount: 50000, dueOn: '2026-12-01' });
    expect(res.status).toBe(200);
    expect(res.json.lines.map((l: any) => [l.label, l.period, l.amount])).toEqual([
      ['Oct 2026', '2026-10', FEE],
      ['Nov 2026', '2026-11', FEE],
      ['Books', null, 50000],
      ['Dec 2026', '2026-12', FEE],
      ['Jan 2027', '2027-01', FEE],
      ['Feb 2027', '2027-02', FEE],
      ['Mar 2027', '2027-03', FEE],
    ]);
    expect(res.json.summary).toMatchObject({
      totalCharged: 6 * FEE + 50000,
      dueToDate: 3 * FEE + 50000,
      outstanding: 3 * FEE + 50000,
      overdueMonths: 4,
    });
    const row = w.ctx.db.select().from(feeCharges).where(eq(feeCharges.label, 'Books')).get()!;
    expect(row).toMatchObject({ createdBy: w.owner.id, academicYearId: yearId(w.ctx) });
    expect(auditRows(w.ctx, 'fee.charge_added')[0]).toMatchObject({
      entity: 'fee_charge',
      entityId: row.id,
      actorName: 'Olivia Owner',
    });
  });

  it('works for a student with no fee plan', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    const res = await add(w, s.id, { label: 'Admission fee', amount: 200000, dueOn: TODAY });
    expect(res.json.plan).toBeNull();
    expect(res.json.summary).toMatchObject({
      outstanding: 200000,
      overdueMonths: 0, // due today is not overdue yet
      paidThrough: null,
    });
  });

  it('rejects bad input', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    const ok = { label: 'Books', amount: 50000, dueOn: '2026-12-01' };
    const bad = [
      { ...ok, amount: 0 },
      { ...ok, amount: -5 },
      { ...ok, amount: 99.5 },
      { ...ok, label: 'x' },
      { ...ok, label: 'x'.repeat(81) },
      { ...ok, dueOn: '2026-02-30' },
      { label: 'Books' },
    ];
    for (const body of bad) expect((await add(w, s.id, body)).status).toBe(422);
    expect((await add(w, 'nope', ok)).status).toBe(404);
    expect(counts(w.ctx).charges).toBe(0);
  });

  it('voiding a charge removes it from the balance and lists it as voided', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const added = await add(w, s.id, { label: 'Books', amount: 50000, dueOn: '2026-12-01' });
    const chargeId = added.json.lines.find((l: any) => l.label === 'Books').chargeId;

    w.ctx.setNow('2026-12-14T09:00:00Z');
    const res = await w.http.post(`/api/charges/${chargeId}/void`, { reason: 'Added by mistake' });
    expect(res.status).toBe(200);
    expect(monthLabels(res.json.lines)).not.toContain('Books');
    expect(res.json.summary.outstanding).toBe(3 * FEE);
    expect(res.json.voidedCharges).toEqual([
      {
        id: chargeId,
        label: 'Books',
        amount: 50000,
        dueOn: '2026-12-01',
        voidReason: 'Added by mistake',
      },
    ]);
    const row = w.ctx.db.select().from(feeCharges).where(eq(feeCharges.id, chargeId)).get()!;
    expect(row).toMatchObject({
      voidedAt: '2026-12-14T09:00:00.000Z',
      voidedBy: w.owner.id,
      amount: 50000,
    });
    expect(auditRows(w.ctx, 'fee.charge_voided')[0]).toMatchObject({ entityId: chargeId });
  });

  it('a voided charge frees money that had been applied to it', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, 3 * FEE);
    const added = await add(w, s.id, { label: 'Fine', amount: 10000, dueOn: '2026-09-01' });
    // Oldest first: the September fine now soaks up part of the payment.
    expect(added.json.summary).toMatchObject({ outstanding: 10000, paidThrough: '2026-11' });
    const chargeId = added.json.lines[0].chargeId;
    const res = await w.http.post(`/api/charges/${chargeId}/void`, { reason: 'Waived by owner' });
    expect(res.json.summary).toMatchObject({ outstanding: 0, paidThrough: '2026-12' });
  });

  it('cannot be voided twice, and needs a reason and an existing charge', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const chargeId = (await statementOf(w, s.id)).lines[0].chargeId;
    const url = `/api/charges/${chargeId}/void`;
    expect((await w.http.post(url, { reason: 'x' })).status).toBe(422);
    expect((await w.http.post(url, { reason: 'Waived' })).status).toBe(200);
    const again = await w.http.post(url, { reason: 'Waived' });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('ALREADY_VOIDED');
    expect((await w.http.post('/api/charges/nope/void', { reason: 'Waived' })).status).toBe(404);
    expect(auditRows(w.ctx, 'fee.charge_voided')).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /students/:id/fees', () => {
  it('returns the full statement: plan, lines, voided charges, payments, institute', async () => {
    const w = await world();
    w.ctx.sqlite
      .prepare(
        "UPDATE institute SET name='Al-Noor Tuition', phone='9811111111', address='12 Park Rd', upi_id='noor@upi'",
      )
      .run();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, 1000);
    await pay(w, s.id, 2000);
    const third = await pay(w, s.id, 3000);
    const second = (await statementOf(w, s.id)).payments[1];
    await w.http.post(`/api/payments/${second.id}/void`, { reason: 'Wrong amount' });
    await w.http.put(`/api/students/${s.id}/fee-plan`, {
      monthlyFee: 200000,
      effectiveFrom: '2027-01',
    });

    const st = await statementOf(w, s.id);
    expect(st.student).toEqual({
      id: s.id,
      admissionNo: s.admissionNo,
      name: 'Asha',
      status: 'active',
      batches: [{ id: w.batch.id, name: w.batch.name }],
    });
    expect(st.plan).toMatchObject({ monthlyFee: 200000, academicYearLabel: '2026-27' });
    expect(st.institute).toEqual({
      name: 'Al-Noor Tuition',
      phone: '9811111111',
      address: '12 Park Rd',
      upiId: 'noor@upi',
    });
    expect(st.voidedCharges).toHaveLength(3); // Jan - Mar at the old price
    // Newest first, voided ones included and flagged.
    expect(st.payments.map((p: any) => [p.amount, p.voided])).toEqual([
      [3000, false],
      [2000, true],
      [1000, false],
    ]);
    expect(st.payments[0].id).toBe(third.json.payment.id);
    // Only non-voided payments count.
    expect(st.summary.paid).toBe(4000);
  });

  it('is empty but valid for a student with no plan, charges or payments', async () => {
    const w = await world();
    const s = await seedStudent(w.ctx, w.batch.id);
    const st = await statementOf(w, s.id);
    expect(st).toMatchObject({ plan: null, lines: [], voidedCharges: [], payments: [] });
    expect(st.summary).toEqual({
      totalCharged: 0,
      dueToDate: 0,
      paid: 0,
      outstanding: 0,
      advance: 0,
      paidThrough: null,
      overdueMonths: 0,
      oldestOverdueOn: null,
      nextDue: null,
    });
  });

  it('answers 404 for an unknown student', async () => {
    const w = await world();
    expect((await w.http.get('/api/students/nope/fees')).status).toBe(404);
  });

  it('recomputes overdue from the clock', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha', FEE, '2026-12');
    w.ctx.setNow('2026-12-05T06:30:00Z'); // due today, not overdue
    let st = await statementOf(w, s.id);
    expect(st.lines[0].overdue).toBe(false);
    expect(st.summary).toMatchObject({ outstanding: FEE, overdueMonths: 0 });
    w.ctx.setNow('2026-12-06T06:30:00Z');
    st = await statementOf(w, s.id);
    expect(st.lines[0].overdue).toBe(true);
    expect(st.summary).toMatchObject({ overdueMonths: 1, oldestOverdueOn: '2026-12-05' });
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /payments', () => {
  it('lists newest first with paging and a total, voided included', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const made = [];
    for (const amount of [1000, 2000, 3000, 4000, 5000]) made.push(await pay(w, s.id, amount));
    await w.http.post(`/api/payments/${made[2]!.json.payment.id}/void`, { reason: 'Wrong amount' });

    const all = await w.http.get('/api/payments');
    expect(all.status).toBe(200);
    expect(all.json.total).toBe(5);
    expect(all.json.items.map((p: any) => [p.amount, p.voided])).toEqual([
      [5000, false],
      [4000, false],
      [3000, true],
      [2000, false],
      [1000, false],
    ]);
    const page = (q: string) => w.http.get(`/api/payments?${q}`);
    expect((await page('limit=2')).json.items.map((p: any) => p.amount)).toEqual([5000, 4000]);
    expect((await page('limit=2&offset=2')).json.items.map((p: any) => p.amount)).toEqual([
      3000, 2000,
    ]);
    const last = await page('limit=2&offset=4');
    expect(last.json.items.map((p: any) => p.amount)).toEqual([1000]);
    expect(last.json.total).toBe(5);
  });

  it('filters by student and by paid-on date (inclusive)', async () => {
    const w = await world();
    const a = await studentWithPlan(w, 'Asha');
    const b = await studentWithPlan(w, 'Bilal');
    await pay(w, a.id, 1000, { paidOn: '2026-12-01' });
    await pay(w, a.id, 2000, { paidOn: '2026-12-10' });
    await pay(w, b.id, 3000, { paidOn: '2026-12-10' });
    await pay(w, b.id, 4000, { paidOn: '2026-12-14' });
    const amounts = async (q: string) =>
      (await w.http.get(`/api/payments?${q}`)).json.items.map((p: any) => p.amount);

    expect(await amounts(`studentId=${a.id}`)).toEqual([2000, 1000]);
    expect(await amounts('from=2026-12-10')).toEqual([4000, 3000, 2000]);
    expect(await amounts('to=2026-12-10')).toEqual([3000, 2000, 1000]);
    expect(await amounts('from=2026-12-10&to=2026-12-10')).toEqual([3000, 2000]);
    expect(await amounts(`studentId=${b.id}&from=2026-12-11`)).toEqual([4000]);
    expect(await amounts('studentId=unknown')).toEqual([]);
    expect(await amounts('studentId=&from=&to=')).toHaveLength(4); // blank filters are ignored
  });

  it('validates its query string', async () => {
    const w = await world();
    for (const q of [
      'limit=0',
      'limit=201',
      'limit=abc',
      'offset=-1',
      'from=yesterday',
      'to=2026-13-01',
    ]) {
      expect((await w.http.get(`/api/payments?${q}`)).status, q).toBe(422);
    }
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /fees/dues', () => {
  async function duesWorld() {
    const w = await world();
    const batchB = seedBatch(w.ctx, 'Std 9 Morning');
    const aarav = await studentWithPlan(w, 'Aarav'); // owes 3 months
    const bilal = await studentWithPlan(w, 'Bilal'); // paid October
    await pay(w, bilal.id, FEE);
    const chitra = await seedStudent(w.ctx, batchB.id, { name: 'Chitra' }); // one month, in Std 9
    givePlan(w, chitra.id, 200000, '2026-12');
    const dev = await studentWithPlan(w, 'Dev'); // paid up to December
    await pay(w, dev.id, 3 * FEE);
    const esha = await studentWithPlan(w, 'Esha'); // paid ahead
    await pay(w, esha.id, 4 * FEE);
    await seedStudent(w.ctx, w.batch.id, { name: 'Farhan' }); // no plan at all
    await studentWithPlan(w, 'Gita', FEE, '2027-01'); // nothing due yet
    const zoya = await studentWithPlan(w, 'Zoya'); // owes 3 months, same as Aarav
    return { w, batchB, aarav, bilal, chitra, dev, esha, zoya };
  }
  const names = (res: { json: { items: { name: string }[] } }) => res.json.items.map((r) => r.name);

  it('lists only students who owe money, largest first, ties by name', async () => {
    const { w, aarav, bilal, chitra, zoya } = await duesWorld();
    const res = await w.http.get('/api/fees/dues');
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(['Aarav', 'Zoya', 'Bilal', 'Chitra']);
    expect(res.json.totals).toEqual({
      outstanding: 3 * FEE + 3 * FEE + 2 * FEE + 200000,
      students: 4,
    });
    expect(res.json.items[0]).toEqual({
      studentId: aarav.id,
      admissionNo: aarav.admissionNo,
      name: 'Aarav',
      batches: [w.batch.name],
      outstanding: 3 * FEE,
      overdueMonths: 3,
      oldestOverdueOn: '2026-10-05',
      paidThrough: null,
      advance: 0,
      contactName: 'Father',
      contactPhone: '9876543210',
    });
    expect(res.json.items[1].studentId).toBe(zoya.id);
    expect(res.json.items[2]).toMatchObject({
      studentId: bilal.id,
      outstanding: 2 * FEE,
      overdueMonths: 2,
      oldestOverdueOn: '2026-11-05',
      paidThrough: '2026-10',
    });
    expect(res.json.items[3]).toMatchObject({
      studentId: chitra.id,
      outstanding: 200000,
      overdueMonths: 1,
    });
  });

  it('a student who prepaid or owes nothing yet is not listed', async () => {
    const { w } = await duesWorld();
    const listed = names(await w.http.get('/api/fees/dues'));
    for (const absent of ['Dev', 'Esha', 'Farhan', 'Gita']) expect(listed).not.toContain(absent);
  });

  it('filters by batch (active enrollments only)', async () => {
    const { w, batchB, chitra } = await duesWorld();
    expect(names(await w.http.get(`/api/fees/dues?batchId=${batchB.id}`))).toEqual(['Chitra']);
    expect(names(await w.http.get(`/api/fees/dues?batchId=${w.batch.id}`))).toEqual([
      'Aarav',
      'Zoya',
      'Bilal',
    ]);
    w.ctx.db
      .update(enrollments)
      .set({ status: 'withdrawn' })
      .where(eq(enrollments.studentId, chitra.id))
      .run();
    expect(names(await w.http.get(`/api/fees/dues?batchId=${batchB.id}`))).toEqual([]);
    const all = await w.http.get('/api/fees/dues');
    expect(all.json.items.find((r: any) => r.name === 'Chitra').batches).toEqual([]);
  });

  it('filters by minimum overdue months', async () => {
    const { w } = await duesWorld();
    expect(names(await w.http.get('/api/fees/dues?minMonths=3'))).toEqual(['Aarav', 'Zoya']);
    expect(names(await w.http.get('/api/fees/dues?minMonths=2'))).toEqual([
      'Aarav',
      'Zoya',
      'Bilal',
    ]);
    expect(names(await w.http.get('/api/fees/dues?minMonths=4'))).toEqual([]);
    expect(names(await w.http.get('/api/fees/dues?minMonths=0'))).toHaveLength(4);
  });

  it('searches name and admission number, ignoring case', async () => {
    const { w, bilal } = await duesWorld();
    expect(names(await w.http.get('/api/fees/dues?q=BIL'))).toEqual(['Bilal']);
    expect(names(await w.http.get(`/api/fees/dues?q=${bilal.admissionNo.toLowerCase()}`))).toEqual([
      'Bilal',
    ]);
    expect(names(await w.http.get('/api/fees/dues?q=zzz'))).toEqual([]);
    const none = await w.http.get('/api/fees/dues?q=zzz');
    expect(none.json).toEqual({ items: [], totals: { outstanding: 0, students: 0 } });
  });

  it('combines filters, and treats blank ones as unset', async () => {
    const { w } = await duesWorld();
    expect(
      names(await w.http.get(`/api/fees/dues?batchId=${w.batch.id}&minMonths=3&q=zoy`)),
    ).toEqual(['Zoya']);
    expect(names(await w.http.get('/api/fees/dues?batchId=&minMonths=&q='))).toHaveLength(4);
  });

  it('rejects an invalid minimum', async () => {
    const { w } = await duesWorld();
    for (const q of ['minMonths=-1', 'minMonths=abc', 'minMonths=1.5']) {
      expect((await w.http.get(`/api/fees/dues?${q}`)).status, q).toBe(422);
    }
  });

  it('picks the contact: primary parent, then the other parent, then the alternate number', async () => {
    const { w, aarav, bilal, chitra } = await duesWorld();
    w.ctx.db
      .update(students)
      .set({ primaryContact: 'mother', motherName: 'Sana', motherPhone: '9123456780' })
      .where(eq(students.id, aarav.id))
      .run();
    w.ctx.db
      .update(students)
      .set({ primaryContact: 'mother', motherName: 'Noor', motherPhone: null })
      .where(eq(students.id, bilal.id))
      .run();
    w.ctx.db
      .update(students)
      .set({ fatherPhone: null, altPhone: '9000000009' })
      .where(eq(students.id, chitra.id))
      .run();
    const rows = (await w.http.get('/api/fees/dues')).json.items;
    const contact = (name: string) => {
      const r = rows.find((x: any) => x.name === name);
      return [r.contactName, r.contactPhone];
    };
    expect(contact('Aarav')).toEqual(['Sana', '9123456780']);
    expect(contact('Bilal')).toEqual(['Father', '9876543210']); // mother has no phone
    expect(contact('Chitra')).toEqual([null, '9000000009']);
  });

  it('reflects voided payments and charges, and counts students who have left', async () => {
    const { w, bilal, chitra } = await duesWorld();
    const bilalReceipt = (await statementOf(w, bilal.id)).payments[0];
    await w.http.post(`/api/payments/${bilalReceipt.id}/void`, { reason: 'Cheque bounced' });
    const chitraCharge = (await statementOf(w, chitra.id)).lines[0];
    await w.http.post(`/api/charges/${chitraCharge.chargeId}/void`, { reason: 'Joined late' });
    w.ctx.db.update(students).set({ status: 'inactive' }).where(eq(students.id, bilal.id)).run();

    const res = await w.http.get('/api/fees/dues');
    expect(names(res)).toEqual(['Aarav', 'Bilal', 'Zoya']);
    expect(res.json.items[1]).toMatchObject({ name: 'Bilal', outstanding: 3 * FEE });
  });
});

// ------------------------------------------------------------------------------------------
describe('GET /fees/dashboard', () => {
  it('reports collections, outstanding and overdue with a controlled clock', async () => {
    const w = await world();
    const s1 = await studentWithPlan(w, 'Aarav'); // Oct - Mar
    const s2 = await studentWithPlan(w, 'Bilal');
    const s3 = await studentWithPlan(w, 'Chitra', 200000, '2026-12');
    await studentWithPlan(w, 'Dev', FEE, '2027-01'); // nothing due yet
    const s5 = await seedStudent(w.ctx, w.batch.id, { name: 'Esha' });
    await w.http.post(`/api/students/${s5.id}/charges`, {
      label: 'Books',
      amount: 25000,
      dueOn: TODAY, // due today: owed, but not overdue
    });

    w.ctx.setNow('2026-11-30T10:00:00Z');
    await pay(w, s1.id, FEE, { paidOn: '2026-11-30' });
    w.ctx.setNow('2026-12-03T10:00:00Z');
    await pay(w, s2.id, 100000, { paidOn: '2026-12-01' });
    w.ctx.setNow('2026-12-14T06:30:00Z');
    await pay(w, s1.id, FEE, { paidOn: TODAY });
    await pay(w, s2.id, 50000, { paidOn: TODAY, mode: 'upi' });
    const chitraPayment = await pay(w, s3.id, 70000, { paidOn: '2026-12-10' });

    let dash = (await w.http.get('/api/fees/dashboard')).json;
    expect(dash).toMatchObject({
      today: TODAY,
      month: '2026-12',
      collectedToday: FEE + 50000,
      collectedThisMonth: 100000 + FEE + 50000 + 70000, // November's payment is excluded
      totalOutstanding: FEE + 2 * FEE + (200000 - 70000) + 25000,
      studentsWithDues: 4,
      overdueStudents: 3, // Esha owes but nothing is overdue yet
    });
    expect(dash.recentPayments.map((p: any) => p.amount)).toEqual([70000, 50000, FEE, 100000, FEE]);

    await w.http.post(`/api/payments/${chitraPayment.json.payment.id}/void`, { reason: 'Bounced' });
    dash = (await w.http.get('/api/fees/dashboard')).json;
    expect(dash).toMatchObject({
      collectedToday: FEE + 50000,
      collectedThisMonth: 100000 + FEE + 50000,
      totalOutstanding: FEE + 2 * FEE + 200000 + 25000,
    });
    expect(dash.recentPayments.map((p: any) => p.amount)).toEqual([50000, FEE, 100000, FEE]);
  });

  it('returns only the 8 most recent payments, newest first', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    for (let i = 1; i <= 10; i++) await pay(w, s.id, i * 1000);
    const { recentPayments } = (await w.http.get('/api/fees/dashboard')).json;
    expect(recentPayments.map((p: any) => p.amount)).toEqual([
      10000, 9000, 8000, 7000, 6000, 5000, 4000, 3000,
    ]);
  });

  it('is all zeros on an empty database', async () => {
    const w = await world();
    expect((await w.http.get('/api/fees/dashboard')).json).toEqual({
      today: TODAY,
      month: '2026-12',
      collectedToday: 0,
      collectedThisMonth: 0,
      totalOutstanding: 0,
      studentsWithDues: 0,
      overdueStudents: 0,
      recentPayments: [],
    });
  });

  it('counts only payments dated inside the current month, whatever was inserted', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, FEE, { paidOn: '2026-12-02' });
    // Rows the API would refuse (e.g. from a future import tool) must not inflate the KPI.
    const base = { studentId: s.id, amount: 77777, mode: 'cash' as const };
    w.ctx.db
      .insert(payments)
      .values([
        { ...base, id: newId(), receiptNo: 'X-1', paidOn: '2026-11-30' },
        { ...base, id: newId(), receiptNo: 'X-2', paidOn: '2027-01-01' },
      ])
      .run();
    const dash = (await w.http.get('/api/fees/dashboard')).json;
    expect(dash.collectedThisMonth).toBe(FEE);
    expect(dash.collectedToday).toBe(0);
  });

  it('rolls "today" and "this month" over at midnight India time', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    w.ctx.setNow('2026-12-31T10:00:00Z'); // 31 Dec, 15:30 IST
    await pay(w, s.id, FEE, { paidOn: '2026-12-31' });
    let dash = (await w.http.get('/api/fees/dashboard')).json;
    expect(dash).toMatchObject({
      today: '2026-12-31',
      collectedToday: FEE,
      collectedThisMonth: FEE,
    });

    w.ctx.setNow('2026-12-31T19:00:00Z'); // 1 Jan 2027, 00:30 IST
    dash = (await w.http.get('/api/fees/dashboard')).json;
    expect(dash).toMatchObject({
      today: '2027-01-01',
      month: '2027-01',
      collectedToday: 0,
      collectedThisMonth: 0,
    });
  });
});

// ------------------------------------------------------------------------------------------
describe('outstandingByStudent', () => {
  it('has an entry for every student and ignores voided charges and payments', async () => {
    const w = await world();
    const a = await studentWithPlan(w, 'Asha');
    const b = await studentWithPlan(w, 'Bilal');
    const c = await seedStudent(w.ctx, w.batch.id, { name: 'Chitra' });
    const receipt = await pay(w, b.id, 3 * FEE);
    expect(Object.fromEntries(outstandingByStudent(w.ctx.db, TODAY))).toEqual({
      [a.id]: 3 * FEE,
      [b.id]: 0,
      [c.id]: 0,
    });
    await w.http.post(`/api/payments/${receipt.json.payment.id}/void`, { reason: 'Bounced' });
    expect(outstandingByStudent(w.ctx.db, TODAY).get(b.id)).toBe(3 * FEE);
    expect(outstandingByStudent(w.ctx.db, '2026-10-01').get(a.id)).toBe(0); // nothing due yet
  });

  it('agrees with each student statement', async () => {
    const w = await world();
    const a = await studentWithPlan(w, 'Asha');
    const b = await studentWithPlan(w, 'Bilal', 120000, '2026-08');
    await pay(w, a.id, 200000);
    await pay(w, b.id, 33333);
    const map = outstandingByStudent(w.ctx.db, TODAY);
    for (const s of [a, b]) {
      expect(map.get(s.id)).toBe((await statementOf(w, s.id)).summary.outstanding);
    }
  });
});

// ------------------------------------------------------------------------------------------
describe('push notifications', () => {
  it("tells the paying student's family, and only them", async () => {
    const w = await world();
    const a = await studentWithPlan(w, 'Asha');
    const b = await studentWithPlan(w, 'Bilal');
    await pay(w, a.id, FEE);
    expect(w.ctx.pushes).toEqual([
      {
        kind: 'studentFamilies',
        targets: [a.id],
        message: {
          title: 'Payment received',
          body: '₹1,500 received. Receipt IQRA-00001',
          url: '/fees',
        },
      },
    ]);
    await pay(w, b.id, 150050);
    expect(w.ctx.pushes[1]).toMatchObject({
      targets: [b.id],
      message: { body: '₹1,500.50 received. Receipt IQRA-00002' },
    });
  });

  it('sends nothing when the payment is refused', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, FEE);
    w.ctx.pushes.length = 0;
    await pay(w, s.id, FEE); // duplicate
    await pay(w, s.id, 0); // invalid
    await pay(w, 'nope', FEE); // unknown student
    await pay(w, s.id, FEE, { paidOn: '2027-01-01' }); // future
    expect(w.ctx.pushes).toEqual([]);
  });

  it('does not notify on voids, plan changes or charges', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await w.http.put(`/api/students/${s.id}/fee-plan`, {
      monthlyFee: 200000,
      effectiveFrom: '2026-11',
    });
    await w.http.post(`/api/students/${s.id}/charges`, {
      label: 'Books',
      amount: 500,
      dueOn: TODAY,
    });
    expect(w.ctx.pushes).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------
describe('audit trail', () => {
  it('records who recorded and who voided a payment, with the details', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const paid = await pay(w, s.id, FEE, { mode: 'upi', reference: 'UPI-77' });
    const id = paid.json.payment.id;
    await w.http.post(`/api/payments/${id}/void`, { reason: 'Entered against wrong student' });

    const [recorded] = auditRows(w.ctx, 'payment.recorded');
    expect(recorded).toMatchObject({
      actorId: w.owner.id,
      actorName: 'Olivia Owner',
      entity: 'payment',
      entityId: id,
    });
    expect(recorded!.summary).toContain('₹1,500');
    expect(recorded!.summary).toContain('IQRA-00001');
    expect(JSON.parse(recorded!.details!)).toEqual({
      studentId: s.id,
      receiptNo: 'IQRA-00001',
      amount: FEE,
      paidOn: TODAY,
      mode: 'upi',
      reference: 'UPI-77',
    });

    const [voided] = auditRows(w.ctx, 'payment.voided');
    expect(voided).toMatchObject({ actorName: 'Olivia Owner', entity: 'payment', entityId: id });
    expect(JSON.parse(voided!.details!)).toMatchObject({
      receiptNo: 'IQRA-00001',
      amount: FEE,
      reason: 'Entered against wrong student',
    });
  });

  it('never stores secrets, and refused requests leave no trace', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    await pay(w, s.id, FEE);
    const before = counts(w.ctx).audit;
    await pay(w, s.id, FEE); // duplicate
    await pay(w, s.id, -1);
    await w.http.post('/api/payments/nope/void', { reason: 'Mistake' });
    expect(counts(w.ctx).audit).toBe(before);
    const everything = JSON.stringify(w.ctx.db.select().from(auditLog).all());
    expect(everything).not.toMatch(/password|passwordHash|scrypt/i);
  });
});

// ------------------------------------------------------------------------------------------
describe('append-only guarantees survive the API', () => {
  it('rows written by the API cannot be edited or deleted underneath it', async () => {
    const w = await world();
    const s = await studentWithPlan(w, 'Asha');
    const paid = await pay(w, s.id, FEE);
    const charge = w.ctx.db.select().from(feeCharges).get()!;
    const payment = w.ctx.db.select().from(payments).get()!;

    expect(() =>
      w.ctx.db.update(payments).set({ amount: 1 }).where(eq(payments.id, payment.id)).run(),
    ).toThrow(/immutable/);
    expect(() =>
      w.ctx.db.update(payments).set({ allocation: '[]' }).where(eq(payments.id, payment.id)).run(),
    ).toThrow(/immutable/);
    expect(() => w.ctx.db.delete(payments).where(eq(payments.id, payment.id)).run()).toThrow(
      /append-only/,
    );
    expect(() =>
      w.ctx.db.update(feeCharges).set({ amount: 1 }).where(eq(feeCharges.id, charge.id)).run(),
    ).toThrow(/immutable/);
    expect(() => w.ctx.db.delete(feeCharges).where(eq(feeCharges.id, charge.id)).run()).toThrow(
      /append-only/,
    );

    await w.http.post(`/api/payments/${paid.json.payment.id}/void`, { reason: 'Mistake' });
    expect(() =>
      w.ctx.db
        .update(payments)
        .set({ voidReason: 'Edited' })
        .where(eq(payments.id, payment.id))
        .run(),
    ).toThrow(/immutable/);
    // The void changed only the void columns.
    expect(w.ctx.db.select().from(payments).get()).toMatchObject({
      amount: FEE,
      receiptNo: 'IQRA-00001',
      allocation: payment.allocation,
      voidReason: 'Mistake',
    });
  });
});

// ------------------------------------------------------------------------------------------
describe('authorization', () => {
  async function authWorld() {
    const w = await world();
    const a = await studentWithPlan(w, 'Asha');
    const b = await studentWithPlan(w, 'Bilal');
    const receiptA = (await pay(w, a.id, FEE)).json.payment.id as string;
    const receiptB = (await pay(w, b.id, FEE)).json.payment.id as string;
    const added = await w.http.post(`/api/students/${a.id}/charges`, {
      label: 'Books',
      amount: 50000,
      dueOn: TODAY,
    });
    const chargeA = added.json.lines.find((l: any) => l.label === 'Books').chargeId as string;
    return { w, a, b, receiptA, receiptB, chargeA };
  }

  it('owner-only endpoints refuse signed-out callers (401), staff and families (403)', async () => {
    const { w, a, receiptA, chargeA } = await authWorld();
    const endpoints: [string, string, unknown?][] = [
      ['PUT', `/api/students/${a.id}/fee-plan`, { monthlyFee: 1, effectiveFrom: '2026-10' }],
      ['POST', `/api/students/${a.id}/charges`, { label: 'Fine', amount: 100, dueOn: TODAY }],
      ['POST', `/api/charges/${chargeA}/void`, { reason: 'Waived' }],
      ['POST', '/api/payments', { studentId: a.id, amount: 777, paidOn: TODAY, mode: 'cash' }],
      ['GET', '/api/payments'],
      ['POST', `/api/payments/${receiptA}/void`, { reason: 'Mistake' }],
      ['GET', '/api/fees/dues'],
      ['GET', '/api/fees/dashboard'],
    ];
    const before = counts(w.ctx);
    const pushes = w.ctx.pushes.length;
    const call = (cookie: string | undefined, [method, path, body]: (typeof endpoints)[number]) => {
      const http = w.ctx.http(cookie);
      return method === 'GET'
        ? http.get(path)
        : method === 'PUT'
          ? http.put(path, body)
          : http.post(path, body);
    };

    for (const endpoint of endpoints) {
      const label = `${endpoint[0]} ${endpoint[1]}`;
      const anon = await call(undefined, endpoint);
      expect(anon.status, `anonymous ${label}`).toBe(401);
      expect(anon.json.error.code).toBe('UNAUTHORIZED');
      const staff = await call(w.staff.cookie, endpoint);
      expect(staff.status, `staff ${label}`).toBe(403);
      expect(staff.json.error.code).toBe('FORBIDDEN');
      const family = await call(a.family.cookie, endpoint);
      expect(family.status, `family ${label}`).toBe(403);
      expect(family.json.error.code).toBe('FORBIDDEN');
    }
    expect(counts(w.ctx)).toEqual(before);
    expect(w.ctx.pushes).toHaveLength(pushes);
  });

  it("GET /students/:id/fees: owner and the student's own family only", async () => {
    const { w, a, b } = await authWorld();
    const url = (id: string) => `/api/students/${id}/fees`;

    expect((await w.ctx.http().get(url(a.id))).status).toBe(401);
    expect((await w.ctx.http(w.staff.cookie).get(url(a.id))).status).toBe(403);
    expect((await w.http.get(url(a.id))).status).toBe(200);
    const own = await w.ctx.http(a.family.cookie).get(url(a.id));
    expect(own.status).toBe(200);
    expect(own.json.student.id).toBe(a.id);
    expect(own.json.summary.outstanding).toBe(2 * FEE + 50000);

    // Another family's child looks exactly like a student that does not exist.
    const other = await w.ctx.http(a.family.cookie).get(url(b.id));
    const ghost = await w.ctx.http(a.family.cookie).get(url('no-such-student'));
    expect(other.status).toBe(404);
    expect(other.json).toEqual(ghost.json);
    expect(JSON.stringify(other.json)).not.toContain('Bilal');
  });

  it("GET /payments/:id: owner and the paying student's family only", async () => {
    const { w, a, b, receiptA, receiptB } = await authWorld();
    const url = (id: string) => `/api/payments/${id}`;

    expect((await w.ctx.http().get(url(receiptA))).status).toBe(401);
    expect((await w.ctx.http(w.staff.cookie).get(url(receiptA))).status).toBe(403);
    expect((await w.http.get(url(receiptA))).json.studentId).toBe(a.id);
    const own = await w.ctx.http(a.family.cookie).get(url(receiptA));
    expect(own.status).toBe(200);
    expect(own.json).toMatchObject({ id: receiptA, receiptNo: 'IQRA-00001', amount: FEE });

    const other = await w.ctx.http(a.family.cookie).get(url(receiptB));
    const ghost = await w.ctx.http(a.family.cookie).get(url('no-such-payment'));
    expect(other.status).toBe(404);
    expect(other.json).toEqual(ghost.json);
    expect(JSON.stringify(other.json)).not.toContain('IQRA-00002');
    expect((await w.http.get(url('no-such-payment'))).status).toBe(404);
    // Staff learn nothing about which ids exist.
    expect((await w.ctx.http(w.staff.cookie).get(url('no-such-payment'))).status).toBe(403);
    expect((await w.ctx.http(b.family.cookie).get(url(receiptB))).status).toBe(200);
  });

  it("a family's statement never contains another student's data", async () => {
    const { w, a } = await authWorld();
    const st = (await w.ctx.http(a.family.cookie).get(`/api/students/${a.id}/fees`)).json;
    const text = JSON.stringify(st);
    expect(text).not.toContain('Bilal');
    expect(st.payments.map((p: any) => p.receiptNo)).toEqual(['IQRA-00001']);
  });

  it('a signed-in user who must change their password is blocked', async () => {
    const { w } = await authWorld();
    w.ctx.sqlite.prepare('UPDATE users SET must_change_password = 1').run();
    const res = await w.http.get('/api/fees/dashboard');
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});
