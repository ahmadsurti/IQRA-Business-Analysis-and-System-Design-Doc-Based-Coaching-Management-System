import { formatDate, type PaymentRecord } from '@iqra/shared';
import { ChevronRight, Receipt } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/format';
import { Avatar, Money } from '@/ui';
import { MODE_LABEL } from './receiptFormat';

/** Receipts as tappable rows. Voided ones are struck through and stamped, never hidden. */
export function PaymentList({
  payments,
  showStudent = false,
}: {
  payments: readonly PaymentRecord[];
  /** Fees home lists everyone's payments; a student's own list does not repeat the name. */
  showStudent?: boolean;
}) {
  return (
    <ul className="card divide-line overflow-hidden">
      {payments.map((p, i) => (
        <li key={p.id} className="rise" style={{ '--i': Math.min(i, 8) } as CSSProperties}>
          <Link
            to={`/payments/${p.id}`}
            className="flex min-h-[4.25rem] items-center gap-3 px-4 py-3 transition hover:bg-navy-50 focus-visible:-outline-offset-4"
          >
            {showStudent ? (
              <Avatar name={p.studentName} />
            ) : (
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center rounded-full bg-marigold-100 text-marigold-700"
              >
                <Receipt size={18} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold text-navy-900">
                {showStudent ? p.studentName : formatDate(p.paidOn)}
              </span>
              <span className="block truncate text-[0.82rem] text-ink-soft">
                {p.receiptNo} · {showStudent ? `${formatDate(p.paidOn)} · ` : ''}
                {MODE_LABEL[p.mode]}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <Money
                paise={p.amount}
                className={cn(
                  'text-lg font-bold',
                  p.voided ? 'text-ink-faint line-through' : 'text-navy-900',
                )}
              />
              {p.voided ? (
                <span className="stamp stamp-bad !border-2 !px-1.5 !py-0 !text-[0.65rem] !tracking-widest">
                  Void
                </span>
              ) : null}
            </span>
            <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
