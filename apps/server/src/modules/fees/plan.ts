import { dueDateFor, formatINR, periodLabel, periodsBetween } from '@iqra/shared';
import { and, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { academicYears, feeCharges, feePlans, students, users } from '../../db/schema';
import { audit } from '../../lib/audit';
import { newId } from '../../lib/ids';
import { getInstitute } from '../institute/service';
import { paidByCharge } from './ledger';
import { loadLedger } from './ledger-data';

export interface SetFeePlanInput {
  studentId: string;
  academicYearId: string;
  /** Paise per month. 0 means "no monthly fee": no new charges are issued. */
  monthlyFee: number;
  /** 'YYYY-MM'. Clamped into the academic year. */
  effectiveFrom: string;
  actorId: string;
}

// Same expression as the column defaults: the plan API has no clock of its own.
const dbNow = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

const clamp = (period: string, first: string, last: string): string =>
  period < first ? first : period > last ? last : period;

/**
 * Creates or updates a student's fee plan for an academic year and issues the monthly charges
 * from `effectiveFrom` to the end of the year. Runs inside the caller's transaction.
 *
 * A charge that is not fully paid (under the current oldest-first waterfall) is voided and
 * re-issued at the new price; a fully paid one keeps the price it was paid at. Calling it twice
 * with the same input changes nothing.
 */
export function setFeePlan(tx: DbLike, input: SetFeePlanInput): void {
  const { studentId, academicYearId, monthlyFee, actorId } = input;
  const year = tx.select().from(academicYears).where(eq(academicYears.id, academicYearId)).get();
  const student = tx
    .select({ name: students.name, admissionNo: students.admissionNo })
    .from(students)
    .where(eq(students.id, studentId))
    .get();
  if (!year) throw new Error(`Unknown academic year ${academicYearId}`);
  if (!student) throw new Error(`Unknown student ${studentId}`);

  const lastPeriod = year.endsOn.slice(0, 7);
  const from = clamp(input.effectiveFrom, year.startsOn.slice(0, 7), lastPeriod);
  const { feeDueDay } = getInstitute(tx);

  const existing = tx
    .select()
    .from(feePlans)
    .where(and(eq(feePlans.studentId, studentId), eq(feePlans.academicYearId, academicYearId)))
    .get();
  const planId = existing?.id ?? newId();
  const planChanged =
    !existing || existing.monthlyFee !== monthlyFee || from < existing.firstPeriod;
  if (!existing) {
    tx.insert(feePlans)
      .values({ id: planId, studentId, academicYearId, monthlyFee, firstPeriod: from, lastPeriod })
      .run();
  } else if (planChanged) {
    tx.update(feePlans)
      .set({
        monthlyFee,
        // Backdating issues charges for earlier months, so the plan has to say it covers them.
        // biome-ignore lint/complexity/useMathMinMax: periods are 'YYYY-MM' strings, not numbers
        firstPeriod: from < existing.firstPeriod ? from : existing.firstPeriod,
        updatedAt: dbNow,
      })
      .where(eq(feePlans.id, planId))
      .run();
  }

  // Decided once, up front: re-pricing a charge can only change what the charges after it
  // absorb, and those are all being re-priced too unless they are already fully paid.
  const ledger = loadLedger(tx, studentId);
  const paid = paidByCharge(ledger.charges, ledger.totalPaid);
  const current = new Map(
    tx
      .select()
      .from(feeCharges)
      .where(
        and(
          eq(feeCharges.studentId, studentId),
          eq(feeCharges.academicYearId, academicYearId),
          isNotNull(feeCharges.period),
          isNull(feeCharges.voidedAt),
          gte(feeCharges.period, from),
        ),
      )
      .all()
      .map((charge) => [charge.period, charge]),
  );

  let voided = 0;
  let issued = 0;
  for (const period of periodsBetween(from, lastPeriod)) {
    const charge = current.get(period);
    if (charge) {
      const fullyPaid = (paid.get(charge.id) ?? 0) >= charge.amount;
      if (fullyPaid || charge.amount === monthlyFee) continue;
      tx.update(feeCharges)
        .set({
          voidedAt: dbNow,
          voidedBy: actorId,
          voidReason: `Fee changed to ${formatINR(monthlyFee)}`,
        })
        .where(eq(feeCharges.id, charge.id))
        .run();
      voided++;
    }
    if (monthlyFee === 0) continue;
    tx.insert(feeCharges)
      .values({
        id: newId(),
        studentId,
        academicYearId,
        period,
        label: periodLabel(period),
        amount: monthlyFee,
        dueOn: dueDateFor(period, feeDueDay),
        createdBy: actorId,
      })
      .run();
    issued++;
  }

  if (!planChanged && voided === 0 && issued === 0) return;
  const actor = tx.select({ name: users.name }).from(users).where(eq(users.id, actorId)).get();
  const oldFee = existing?.monthlyFee ?? null;
  const fee =
    oldFee === null || oldFee === monthlyFee
      ? `${formatINR(monthlyFee)}/month`
      : `${formatINR(oldFee)} to ${formatINR(monthlyFee)}/month`;
  audit(
    tx,
    { id: actorId, name: actor?.name ?? null },
    {
      action: 'fee.plan_set',
      entity: 'fee_plan',
      entityId: planId,
      summary: `Fee plan for ${student.name} (${student.admissionNo}): ${fee} from ${periodLabel(from)}`,
      details: {
        studentId,
        academicYearId,
        oldFee,
        newFee: monthlyFee,
        effectiveFrom: from,
        chargesVoided: voided,
        chargesIssued: issued,
      },
    },
  );
}
