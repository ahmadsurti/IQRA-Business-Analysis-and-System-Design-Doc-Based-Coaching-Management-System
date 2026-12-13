import type { DuesRow } from '@iqra/shared';
import { pluralize } from '@/lib/format';

export type DuesSort = 'oldest' | 'amount';

export interface DuesView {
  sort: DuesSort;
  /** Batch name, or '' for all batches. */
  batch: string;
  /** Matches student name or admission number. */
  q: string;
}

/** Everyone with dues is loaded once (a centre has a few hundred students), so filtering is local and instant. */
export function visibleDues(rows: readonly DuesRow[], { sort, batch, q }: DuesView): DuesRow[] {
  const needle = q.trim().toLowerCase();
  const kept = rows.filter(
    (r) =>
      (batch === '' || r.batches.includes(batch)) &&
      (needle === '' ||
        r.name.toLowerCase().includes(needle) ||
        r.admissionNo.toLowerCase().includes(needle)),
  );
  const byAmount = (a: DuesRow, b: DuesRow) =>
    b.outstanding - a.outstanding || a.name.localeCompare(b.name);
  return kept.sort(
    sort === 'amount'
      ? byAmount
      : (a, b) => {
          // Not-yet-overdue rows (due today) have no overdue date and go last.
          if (a.oldestOverdueOn === b.oldestOverdueOn) return byAmount(a, b);
          if (a.oldestOverdueOn === null) return 1;
          if (b.oldestOverdueOn === null) return -1;
          return a.oldestOverdueOn < b.oldestOverdueOn ? -1 : 1;
        },
  );
}

export const batchNames = (rows: readonly DuesRow[]): string[] =>
  [...new Set(rows.flatMap((r) => r.batches))].sort((a, b) => a.localeCompare(b));

export const overdueText = (row: Pick<DuesRow, 'overdueMonths'>): string =>
  row.overdueMonths > 0 ? `${pluralize(row.overdueMonths, 'month')} overdue` : 'Due now';
