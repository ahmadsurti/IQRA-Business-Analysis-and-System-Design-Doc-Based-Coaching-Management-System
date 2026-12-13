import {
  type AuthUser,
  type chargeSchema,
  type DuesResponse,
  type DuesRow,
  type FeeDashboard,
  type FeeStatement,
  type FeeSummary,
  formatINR,
  type PaymentAllocation,
  type PaymentCreated,
  type PaymentRecord,
  type paymentSchema,
  todayIST,
} from '@iqra/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  lte,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { Db, DbLike } from '../../db/client';
import {
  academicYears,
  batches,
  enrollments,
  feeCharges,
  feePlans,
  payments,
  students,
  users,
} from '../../db/schema';
import { audit } from '../../lib/audit';
import { conflict, HttpError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { formatReceiptNo, nextSequence } from '../../lib/sequences';
import { findCurrentYear } from '../academics/current-year';
import { getInstitute } from '../institute/service';
import { pickContact } from '../students/contact';
import { getStudentSummaries } from '../students/summary';
import { allocate, paidOnProblem, settle } from './ledger';
import { loadAllLedgers, loadLedger } from './ledger-data';
import { setFeePlan } from './plan';

export type PaymentInput = z.infer<typeof paymentSchema>;
export type ChargeInput = z.infer<typeof chargeSchema>;

/** A second identical payment inside this window is treated as a double-tap. */
const DUPLICATE_WINDOW_MS = 60_000;
const RECENT_PAYMENTS = 8;

const validationError = (field: string, message: string) =>
  new HttpError(422, 'VALIDATION', message, { [field]: message });

const requireStudent = (db: DbLike, studentId: string) => {
  const student = db
    .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
    .from(students)
    .where(eq(students.id, studentId))
    .get();
  if (!student) throw notFound('Student not found');
  return student;
};

// ---------------------------------------------------------------- payment records
const paymentSelect = (db: DbLike) =>
  db
    .select({
      payment: payments,
      studentName: students.name,
      admissionNo: students.admissionNo,
      createdByName: users.name,
    })
    .from(payments)
    .innerJoin(students, eq(students.id, payments.studentId))
    .leftJoin(users, eq(users.id, payments.createdBy));

type PaymentRow = ReturnType<ReturnType<typeof paymentSelect>['all']>[number];

function toPaymentRecord({
  payment: p,
  studentName,
  admissionNo,
  createdByName,
}: PaymentRow): PaymentRecord {
  return {
    id: p.id,
    receiptNo: p.receiptNo,
    studentId: p.studentId,
    studentName,
    admissionNo,
    amount: p.amount,
    paidOn: p.paidOn,
    mode: p.mode,
    reference: p.reference,
    note: p.note,
    allocation: JSON.parse(p.allocation) as PaymentAllocation[],
    createdAt: p.createdAt,
    createdByName,
    voided: p.voidedAt !== null,
    voidedAt: p.voidedAt,
    voidReason: p.voidReason,
  };
}

/** Newest first. Rows recorded in the same clock tick keep their insertion order (rowid). */
function findPayments(
  db: DbLike,
  where: SQL | undefined,
  page?: { limit: number; offset: number },
): PaymentRecord[] {
  const query = paymentSelect(db)
    .where(where)
    .orderBy(desc(payments.createdAt), sql`payments.rowid desc`)
    .$dynamic();
  return (page ? query.limit(page.limit).offset(page.offset) : query).all().map(toPaymentRecord);
}

export const getPayment = (db: DbLike, id: string): PaymentRecord | null =>
  findPayments(db, eq(payments.id, id))[0] ?? null;

export function listPayments(
  db: DbLike,
  filters: { from?: string; to?: string; studentId?: string; limit: number; offset: number },
): { items: PaymentRecord[]; total: number } {
  const where = and(
    filters.from ? gte(payments.paidOn, filters.from) : undefined,
    filters.to ? lte(payments.paidOn, filters.to) : undefined,
    filters.studentId ? eq(payments.studentId, filters.studentId) : undefined,
  );
  const total = db.select({ n: count() }).from(payments).where(where).get()?.n ?? 0;
  return { items: findPayments(db, where, filters), total };
}

// ---------------------------------------------------------------- statement
export function getFeeStatement(db: DbLike, studentId: string, now: Date): FeeStatement {
  const today = todayIST(now);
  const [student] = getStudentSummaries(db, [studentId]);
  if (!student) throw notFound('Student not found');

  const { charges, totalPaid } = loadLedger(db, studentId);
  const { lines, summary } = settle(charges, totalPaid, today);

  const year = findCurrentYear(db);
  const plan = year
    ? db
        .select()
        .from(feePlans)
        .where(and(eq(feePlans.studentId, studentId), eq(feePlans.academicYearId, year.id)))
        .get()
    : undefined;
  const voidedCharges = db
    .select({
      id: feeCharges.id,
      label: feeCharges.label,
      amount: feeCharges.amount,
      dueOn: feeCharges.dueOn,
      voidReason: feeCharges.voidReason,
    })
    .from(feeCharges)
    .where(and(eq(feeCharges.studentId, studentId), isNotNull(feeCharges.voidedAt)))
    .orderBy(asc(feeCharges.dueOn), asc(feeCharges.id))
    .all();
  const { name, phone, address, upiId } = getInstitute(db);

  return {
    student,
    plan:
      plan && year
        ? {
            id: plan.id,
            academicYearId: plan.academicYearId,
            academicYearLabel: year.label,
            monthlyFee: plan.monthlyFee,
            firstPeriod: plan.firstPeriod,
            lastPeriod: plan.lastPeriod,
          }
        : null,
    summary,
    lines,
    voidedCharges,
    payments: findPayments(db, eq(payments.studentId, studentId)),
    institute: { name, phone, address, upiId },
  };
}

// ---------------------------------------------------------------- fee plan & charges
export function changeFeePlan(
  db: Db,
  studentId: string,
  input: { monthlyFee: number; effectiveFrom: string; academicYearId?: string },
  actor: AuthUser,
  now: Date,
): FeeStatement {
  requireStudent(db, studentId);
  const year = input.academicYearId
    ? db.select().from(academicYears).where(eq(academicYears.id, input.academicYearId)).get()
    : findCurrentYear(db);
  if (!year) {
    throw input.academicYearId
      ? notFound('Academic year not found')
      : conflict('Set a current academic year first', 'NO_CURRENT_YEAR');
  }
  db.transaction((tx) => {
    setFeePlan(tx, {
      studentId,
      academicYearId: year.id,
      monthlyFee: input.monthlyFee,
      effectiveFrom: input.effectiveFrom,
      actorId: actor.id,
    });
  });
  return getFeeStatement(db, studentId, now);
}

export function addCharge(
  db: Db,
  studentId: string,
  input: ChargeInput,
  actor: AuthUser,
  now: Date,
): FeeStatement {
  db.transaction((tx) => {
    const student = requireStudent(tx, studentId);
    const year = findCurrentYear(tx);
    if (!year) throw conflict('Set a current academic year first', 'NO_CURRENT_YEAR');
    const id = newId();
    tx.insert(feeCharges)
      .values({
        id,
        studentId,
        academicYearId: year.id,
        period: null,
        label: input.label,
        amount: input.amount,
        dueOn: input.dueOn,
        createdBy: actor.id,
        createdAt: now.toISOString(),
      })
      .run();
    audit(tx, actor, {
      action: 'fee.charge_added',
      entity: 'fee_charge',
      entityId: id,
      summary: `Added charge "${input.label}" of ${formatINR(input.amount)} for ${student.name} (${student.admissionNo})`,
      details: { studentId, label: input.label, amount: input.amount, dueOn: input.dueOn },
    });
  });
  return getFeeStatement(db, studentId, now);
}

export function voidCharge(
  db: Db,
  chargeId: string,
  reason: string,
  actor: AuthUser,
  now: Date,
): FeeStatement {
  const studentId = db.transaction((tx) => {
    const charge = tx.select().from(feeCharges).where(eq(feeCharges.id, chargeId)).get();
    if (!charge) throw notFound('Charge not found');
    if (charge.voidedAt) throw conflict('This charge is already voided', 'ALREADY_VOIDED');
    const student = requireStudent(tx, charge.studentId);
    tx.update(feeCharges)
      .set({ voidedAt: now.toISOString(), voidedBy: actor.id, voidReason: reason })
      .where(eq(feeCharges.id, chargeId))
      .run();
    audit(tx, actor, {
      action: 'fee.charge_voided',
      entity: 'fee_charge',
      entityId: chargeId,
      summary: `Voided charge "${charge.label}" of ${formatINR(charge.amount)} for ${student.name} (${student.admissionNo}): ${reason}`,
      details: {
        studentId: charge.studentId,
        label: charge.label,
        amount: charge.amount,
        dueOn: charge.dueOn,
        reason,
      },
    });
    return charge.studentId;
  });
  return getFeeStatement(db, studentId, now);
}

// ---------------------------------------------------------------- payments
export function recordPayment(
  db: Db,
  input: PaymentInput,
  actor: AuthUser,
  now: Date,
): PaymentCreated {
  const today = todayIST(now);
  const dateProblem = paidOnProblem(input.paidOn, today);
  if (dateProblem) throw validationError('paidOn', dateProblem);

  return db.transaction((tx) => {
    const student = requireStudent(tx, input.studentId);

    const cutoff = new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString();
    const duplicate = tx
      .select({ receiptNo: payments.receiptNo })
      .from(payments)
      .where(
        and(
          eq(payments.studentId, input.studentId),
          eq(payments.amount, input.amount),
          eq(payments.paidOn, input.paidOn),
          eq(payments.mode, input.mode),
          input.reference === null
            ? isNull(payments.reference)
            : eq(payments.reference, input.reference),
          isNull(payments.voidedAt),
          gt(payments.createdAt, cutoff),
        ),
      )
      .get();
    if (duplicate) {
      throw conflict(
        `This looks like a double entry: receipt ${duplicate.receiptNo} has the same student, amount, date and mode`,
        'DUPLICATE_PAYMENT',
      );
    }

    const { charges, totalPaid } = loadLedger(tx, input.studentId);
    const allocation = allocate(charges, totalPaid, input.amount, today);
    const receiptNo = formatReceiptNo(getInstitute(tx).receiptPrefix, nextSequence(tx, 'receipt'));
    const id = newId();
    tx.insert(payments)
      .values({
        id,
        receiptNo,
        studentId: input.studentId,
        amount: input.amount,
        paidOn: input.paidOn,
        mode: input.mode,
        reference: input.reference,
        note: input.note,
        allocation: JSON.stringify(allocation),
        createdBy: actor.id,
        createdAt: now.toISOString(),
      })
      .run();
    audit(tx, actor, {
      action: 'payment.recorded',
      entity: 'payment',
      entityId: id,
      summary: `Recorded ${formatINR(input.amount)} (${receiptNo}) from ${student.name} (${student.admissionNo})`,
      details: {
        studentId: input.studentId,
        receiptNo,
        amount: input.amount,
        paidOn: input.paidOn,
        mode: input.mode,
        reference: input.reference,
      },
    });

    return {
      payment: getPayment(tx, id)!,
      summary: settle(charges, totalPaid + input.amount, today).summary,
    };
  });
}

export function voidPayment(
  db: Db,
  paymentId: string,
  reason: string,
  actor: AuthUser,
  now: Date,
): PaymentRecord {
  return db.transaction((tx) => {
    const payment = getPayment(tx, paymentId);
    if (!payment) throw notFound('Payment not found');
    if (payment.voided) {
      throw conflict(`Receipt ${payment.receiptNo} is already voided`, 'ALREADY_VOIDED');
    }
    tx.update(payments)
      .set({ voidedAt: now.toISOString(), voidedBy: actor.id, voidReason: reason })
      .where(eq(payments.id, paymentId))
      .run();
    audit(tx, actor, {
      action: 'payment.voided',
      entity: 'payment',
      entityId: paymentId,
      summary: `Voided receipt ${payment.receiptNo} (${formatINR(payment.amount)}) of ${payment.studentName} (${payment.admissionNo}): ${reason}`,
      details: {
        studentId: payment.studentId,
        receiptNo: payment.receiptNo,
        amount: payment.amount,
        reason,
      },
    });
    return getPayment(tx, paymentId)!;
  });
}

// ---------------------------------------------------------------- dues & dashboard
/** Summary for every student that has a charge or a payment, from two grouped queries. */
function summarizeAll(db: DbLike, today: string): Map<string, FeeSummary> {
  const summaries = new Map<string, FeeSummary>();
  for (const [studentId, { charges, totalPaid }] of loadAllLedgers(db)) {
    summaries.set(studentId, settle(charges, totalPaid, today).summary);
  }
  return summaries;
}

/** What each student owes right now. Every student is present; one without charges owes 0. */
export function outstandingByStudent(db: DbLike, today: string): Map<string, number> {
  const summaries = summarizeAll(db, today);
  return new Map(
    db
      .select({ id: students.id })
      .from(students)
      .all()
      .map(({ id }) => [id, summaries.get(id)?.outstanding ?? 0]),
  );
}

export interface DuesFilters {
  batchId?: string;
  minMonths?: number;
  q?: string;
}

export function getDues(db: DbLike, now: Date, filters: DuesFilters): DuesResponse {
  const summaries = summarizeAll(db, todayIST(now));

  const activeBatches = new Map<string, { id: string; name: string }[]>();
  const enrolled = db
    .select({ studentId: enrollments.studentId, id: batches.id, name: batches.name })
    .from(enrollments)
    .innerJoin(batches, eq(batches.id, enrollments.batchId))
    .where(eq(enrollments.status, 'active'))
    .orderBy(asc(batches.name))
    .all();
  for (const { studentId, ...batch } of enrolled) {
    activeBatches.set(studentId, [...(activeBatches.get(studentId) ?? []), batch]);
  }

  const needle = filters.q?.trim().toLowerCase();
  const items: DuesRow[] = [];
  for (const student of db.select().from(students).all()) {
    const summary = summaries.get(student.id);
    if (!summary || summary.outstanding <= 0) continue;
    if (filters.minMonths !== undefined && summary.overdueMonths < filters.minMonths) continue;
    const studentBatches = activeBatches.get(student.id) ?? [];
    if (filters.batchId && !studentBatches.some((b) => b.id === filters.batchId)) continue;
    if (
      needle &&
      !student.name.toLowerCase().includes(needle) &&
      !student.admissionNo.toLowerCase().includes(needle)
    ) {
      continue;
    }
    const contact = pickContact(student);
    items.push({
      studentId: student.id,
      admissionNo: student.admissionNo,
      name: student.name,
      batches: studentBatches.map((b) => b.name),
      outstanding: summary.outstanding,
      overdueMonths: summary.overdueMonths,
      oldestOverdueOn: summary.oldestOverdueOn,
      paidThrough: summary.paidThrough,
      advance: summary.advance,
      contactName: contact.name,
      contactPhone: contact.phone,
    });
  }

  items.sort(
    (a, b) =>
      b.outstanding - a.outstanding ||
      a.name.localeCompare(b.name) ||
      a.studentId.localeCompare(b.studentId),
  );
  return {
    items,
    totals: {
      outstanding: items.reduce((sum, r) => sum + r.outstanding, 0),
      students: items.length,
    },
  };
}

export function getDashboard(db: DbLike, now: Date): FeeDashboard {
  const today = todayIST(now);
  const month = today.slice(0, 7);
  const received = (from: string, to: string): number =>
    db
      .select({ total: sql<number>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(and(isNull(payments.voidedAt), gte(payments.paidOn, from), lte(payments.paidOn, to)))
      .get()?.total ?? 0;

  let totalOutstanding = 0;
  let studentsWithDues = 0;
  let overdueStudents = 0;
  for (const summary of summarizeAll(db, today).values()) {
    if (summary.outstanding > 0) {
      totalOutstanding += summary.outstanding;
      studentsWithDues++;
    }
    if (summary.overdueMonths > 0) overdueStudents++;
  }

  return {
    today,
    month,
    collectedToday: received(today, today),
    collectedThisMonth: received(`${month}-01`, `${month}-31`),
    totalOutstanding,
    studentsWithDues,
    overdueStudents,
    recentPayments: findPayments(db, isNull(payments.voidedAt), {
      limit: RECENT_PAYMENTS,
      offset: 0,
    }),
  };
}
