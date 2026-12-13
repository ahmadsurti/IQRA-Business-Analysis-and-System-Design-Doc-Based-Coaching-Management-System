import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DbLike } from '../../db/client';
import { feeCharges, payments } from '../../db/schema';
import type { LedgerCharge } from './ledger';

/** Everything `settle` needs for one student. Voided rows are excluded. */
export interface Ledger {
  charges: LedgerCharge[];
  totalPaid: number;
}

const chargeColumns = {
  id: feeCharges.id,
  period: feeCharges.period,
  label: feeCharges.label,
  dueOn: feeCharges.dueOn,
  amount: feeCharges.amount,
};

const paidTotal = sql<number>`coalesce(sum(${payments.amount}), 0)`;

/** All years: the payment pool is not tied to an academic year. */
export function loadLedger(db: DbLike, studentId: string): Ledger {
  const charges = db
    .select(chargeColumns)
    .from(feeCharges)
    .where(and(eq(feeCharges.studentId, studentId), isNull(feeCharges.voidedAt)))
    .all();
  const paid = db
    .select({ total: paidTotal })
    .from(payments)
    .where(and(eq(payments.studentId, studentId), isNull(payments.voidedAt)))
    .get();
  return { charges, totalPaid: paid?.total ?? 0 };
}

/** Two grouped queries for every student that has a charge or a payment (no per-student reads). */
export function loadAllLedgers(db: DbLike): Map<string, Ledger> {
  const ledgers = new Map<string, Ledger>();
  const ledgerOf = (studentId: string): Ledger => {
    let ledger = ledgers.get(studentId);
    if (!ledger) {
      ledger = { charges: [], totalPaid: 0 };
      ledgers.set(studentId, ledger);
    }
    return ledger;
  };

  const charges = db
    .select({ studentId: feeCharges.studentId, ...chargeColumns })
    .from(feeCharges)
    .where(isNull(feeCharges.voidedAt))
    .all();
  for (const { studentId, ...charge } of charges) ledgerOf(studentId).charges.push(charge);

  const paid = db
    .select({ studentId: payments.studentId, total: paidTotal })
    .from(payments)
    .where(isNull(payments.voidedAt))
    .groupBy(payments.studentId)
    .all();
  for (const { studentId, total } of paid) ledgerOf(studentId).totalPaid = total;

  return ledgers;
}
