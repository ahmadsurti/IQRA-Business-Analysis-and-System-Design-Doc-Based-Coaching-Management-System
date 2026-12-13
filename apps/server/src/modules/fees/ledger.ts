import type { FeeSummary, PaymentAllocation, StatementLine } from '@iqra/shared';

/**
 * The fee ledger, as pure functions. Money is never stored per charge: payments are one pool
 * that settles the oldest charge first, recomputed on every read. The caller passes only
 * non-voided charges and the sum of non-voided payments.
 */

export interface LedgerCharge {
  id: string;
  /** 'YYYY-MM' for monthly tuition, null for one-off charges. */
  period: string | null;
  label: string;
  dueOn: string;
  amount: number;
}

export const ADVANCE_LABEL = 'Advance (not yet billed)';

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Payments settle charges in this order: dueOn, then period (one-offs last), then id. */
function compareCharges(a: LedgerCharge, b: LedgerCharge): number {
  const byPeriod =
    a.period === b.period
      ? 0
      : a.period === null
        ? 1
        : b.period === null
          ? -1
          : compareText(a.period, b.period);
  return compareText(a.dueOn, b.dueOn) || byPeriod || compareText(a.id, b.id);
}

const inSettlementOrder = (charges: readonly LedgerCharge[]): LedgerCharge[] =>
  [...charges].sort(compareCharges);

/** How much of the pool each charge absorbs, oldest first. */
function fill(ordered: readonly LedgerCharge[], pool: number): number[] {
  let left = pool;
  return ordered.map((charge) => {
    const paid = Math.min(charge.amount, left);
    left -= paid;
    return paid;
  });
}

/** Amount of each charge covered by `totalPaid` under the oldest-first rule, keyed by charge id. */
export function paidByCharge(
  charges: readonly LedgerCharge[],
  totalPaid: number,
): Map<string, number> {
  const ordered = inSettlementOrder(charges);
  const paid = fill(ordered, totalPaid);
  return new Map(ordered.map((charge, i) => [charge.id, paid[i]!]));
}

export function settle(
  charges: readonly LedgerCharge[],
  totalPaid: number,
  today: string,
): { lines: StatementLine[]; summary: FeeSummary } {
  const ordered = inSettlementOrder(charges);
  const paidAmounts = fill(ordered, totalPaid);

  const lines: StatementLine[] = ordered.map((charge, i) => {
    const paid = paidAmounts[i]!;
    const remaining = charge.amount - paid;
    return {
      chargeId: charge.id,
      period: charge.period,
      label: charge.label,
      dueOn: charge.dueOn,
      amount: charge.amount,
      paid,
      remaining,
      status: remaining === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
      overdue: remaining > 0 && charge.dueOn < today,
    };
  });

  const dueToDate = lines.reduce((sum, l) => (l.dueOn <= today ? sum + l.amount : sum), 0);
  const overdue = lines.filter((l) => l.overdue);
  const next = lines.find((l) => l.remaining > 0);

  // Walk from the oldest charge and stop at the first one not fully paid.
  let paidThrough: string | null = null;
  for (const line of lines) {
    if (line.remaining > 0) break;
    if (line.period !== null) paidThrough = line.period;
  }

  return {
    lines,
    summary: {
      totalCharged: lines.reduce((sum, l) => sum + l.amount, 0),
      dueToDate,
      paid: totalPaid,
      outstanding: Math.max(0, dueToDate - totalPaid),
      advance: Math.max(0, totalPaid - dueToDate),
      paidThrough,
      overdueMonths: overdue.length,
      oldestOverdueOn: overdue[0]?.dueOn ?? null,
      nextDue: next ? { dueOn: next.dueOn, label: next.label, remaining: next.remaining } : null,
    },
  };
}

/**
 * What a NEW payment of `amount` covers, given `paidBefore` already received: the difference
 * between the ledger before and after it. The amounts always add up to `amount`.
 */
export function allocate(
  charges: readonly LedgerCharge[],
  paidBefore: number,
  amount: number,
  today: string,
): PaymentAllocation[] {
  const before = settle(charges, paidBefore, today);
  const after = settle(charges, paidBefore + amount, today);

  const allocation: PaymentAllocation[] = [];
  after.lines.forEach((line, i) => {
    const covered = line.paid - before.lines[i]!.paid;
    if (covered > 0) {
      allocation.push({
        label: line.remaining > 0 ? `${line.label} (part)` : line.label,
        amount: covered,
      });
    }
  });

  const { totalCharged } = after.summary;
  const advance =
    Math.max(0, paidBefore + amount - totalCharged) - Math.max(0, paidBefore - totalCharged);
  if (advance > 0) allocation.push({ label: ADVANCE_LABEL, amount: advance });
  return allocation;
}

/** Why a payment date is unacceptable, or null. Not in the future, not more than 5 years back. */
export function paidOnProblem(paidOn: string, today: string): string | null {
  if (paidOn > today) return 'Payment date cannot be in the future';
  const earliest = `${Number(today.slice(0, 4)) - 5}${today.slice(4)}`;
  if (paidOn < earliest) return 'Payment date cannot be more than 5 years ago';
  return null;
}
