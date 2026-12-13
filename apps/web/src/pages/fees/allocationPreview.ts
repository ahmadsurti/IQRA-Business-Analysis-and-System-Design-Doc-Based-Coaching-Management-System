import type { StatementLine } from '@iqra/shared';
import { pluralize } from '@/lib/format';

type Line = Pick<StatementLine, 'label' | 'remaining' | 'period'>;

export interface PreviewItem {
  label: string;
  /** Paise of this payment that land on the line. */
  applied: number;
  /** Paise still owed on the line afterwards; 0 means it is paid in full. */
  left: number;
}

export interface AllocationPreview {
  items: PreviewItem[];
  /** Money beyond every charge issued so far. */
  advance: number;
}

/**
 * Mirrors the server's oldest-charge-first waterfall (modules/fees/ledger.ts `allocate`).
 * `lines` come from the statement already settled, in settlement order, so only `remaining`
 * matters. The server's response stays the truth; this is what the owner sees while typing.
 */
export function previewAllocation(lines: readonly Line[], amount: number): AllocationPreview {
  const items: PreviewItem[] = [];
  let left = Number.isFinite(amount) && amount > 0 ? Math.trunc(amount) : 0;
  for (const line of lines) {
    if (left === 0) break;
    if (line.remaining <= 0) continue;
    const applied = Math.min(line.remaining, left);
    items.push({ label: line.label, applied, left: line.remaining - applied });
    left -= applied;
  }
  return { items, advance: left };
}

export interface QuickAmount {
  key: string;
  label: string;
  amount: number;
}

/**
 * One-tap amounts for the payment form, ascending and without duplicates:
 * the next 1-2 unpaid charges, everything due now, and everything left this year.
 * When two shortcuts land on the same amount the more descriptive one wins.
 */
export function quickAmounts(lines: readonly Line[], outstanding: number): QuickAmount[] {
  const unpaid = lines.filter((l) => l.remaining > 0);
  const total = unpaid.reduce((sum, l) => sum + l.remaining, 0);

  const candidates: QuickAmount[] = [];
  if (outstanding > 0) candidates.push({ key: 'dues', label: 'Full dues', amount: outstanding });
  if (total > outstanding) candidates.push({ key: 'year', label: 'Rest of year', amount: total });
  for (const n of [2, 1]) {
    const span = unpaid.slice(0, n);
    if (span.length < n) continue;
    const amount = span.reduce((sum, l) => sum + l.remaining, 0);
    // A one-off charge (books, admission) in the span would make "2 months" a lie.
    const label = span.every((l) => l.period !== null)
      ? pluralize(n, 'month')
      : `Up to ${span[n - 1]?.label}`;
    candidates.push({ key: `m${n}`, label, amount });
  }

  const unique: QuickAmount[] = [];
  for (const c of candidates) {
    if (c.amount > 0 && !unique.some((u) => u.amount === c.amount)) unique.push(c);
  }
  return unique.sort((a, b) => a.amount - b.amount);
}
