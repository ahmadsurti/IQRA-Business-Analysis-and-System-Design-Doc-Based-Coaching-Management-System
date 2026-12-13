import { formatDate, type PaymentRecord, periodLabel } from '@iqra/shared';
import { Ban, Check, Clock, Plus } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/format';
import { Badge, type BadgeTone, Money } from '@/ui';
import {
  type AllocationKind,
  amountInWords,
  describeAllocation,
  formatInstant,
  formatInstantDate,
  KIND_TEXT,
  MODE_LABEL,
} from './receiptFormat';

export interface ReceiptStatus {
  paidThrough: string | null;
  outstanding: number;
  advance: number;
  asOn: string;
}

const KIND_TONE: Record<AllocationKind, BadgeTone> = {
  full: 'good',
  part: 'warn',
  advance: 'info',
};
const KIND_ICON = { full: Check, part: Clock, advance: Plus };

/**
 * The receipt as a page of the exercise book: what was paid, what it covered (the snapshot taken
 * at the time) and, for a live receipt, where the account stands today. Prints on its own.
 */
export function Receipt({
  payment,
  institute,
  status,
}: {
  payment: PaymentRecord;
  institute: { name: string; address: string | null; phone: string | null };
  status: ReceiptStatus | null;
}) {
  const lines = describeAllocation(payment.allocation);
  return (
    <article
      aria-label={`Receipt ${payment.receiptNo}`}
      className="rise overflow-hidden rounded-(--radius-card) border border-t-[10px] border-line border-t-navy-900 bg-card shadow-(--shadow-card) [-webkit-print-color-adjust:exact] [print-color-adjust:exact] print:shadow-none"
    >
      <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-7 sm:pt-6">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-black leading-tight text-navy-900">
            <span className="highlight">{institute.name}</span>
          </h2>
          {institute.address ? (
            <p className="mt-1.5 text-[0.82rem] text-ink-soft">{institute.address}</p>
          ) : null}
          {institute.phone ? (
            <p className="text-[0.82rem] text-ink-soft">Phone: {institute.phone}</p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="eyebrow">Receipt</p>
          <p className="num text-2xl font-black leading-tight text-navy-900">{payment.receiptNo}</p>
        </div>
      </header>

      {payment.voided ? (
        <div className="mx-5 mt-5 flex gap-3 rounded-xl border border-pen-100 bg-pen-50 p-3.5 text-pen-700 sm:mx-7">
          <Ban size={20} className="mt-0.5 shrink-0" aria-hidden />
          <div className="min-w-0 text-[0.9rem]">
            <p className="font-extrabold">
              This receipt was voided
              {payment.voidedAt ? ` on ${formatInstantDate(payment.voidedAt)}` : ''}
            </p>
            <p className="break-words">Reason: {payment.voidReason}</p>
          </div>
        </div>
      ) : null}

      <dl className="mt-6 grid grid-cols-2 gap-4 px-5 sm:px-7">
        <div className="min-w-0">
          <dt className="eyebrow">Received from</dt>
          <dd className="mt-1 break-words font-display text-lg font-bold text-navy-900">
            {payment.studentName}
          </dd>
          <dd className="text-[0.85rem] text-ink-soft">Admission no. {payment.admissionNo}</dd>
        </div>
        <div className="text-right">
          <dt className="eyebrow">Date</dt>
          <dd className="mt-1 font-display text-lg font-bold text-navy-900">
            {formatDate(payment.paidOn)}
          </dd>
        </div>
      </dl>

      <section className="mt-6 px-5 sm:px-7" aria-label="Amount">
        <p className="eyebrow">Amount received</p>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <Money
            paise={payment.amount}
            className={cn(
              'text-[2.75rem] font-black leading-none',
              payment.voided ? 'text-ink-faint line-through decoration-pen-600' : 'text-navy-900',
            )}
          />
          <span className={cn('stamp', payment.voided ? 'stamp-bad' : 'stamp-good')}>
            {payment.voided ? 'Void' : 'Paid'}
          </span>
        </div>
        <p className="mt-2 text-[0.88rem] italic text-ink-soft">{amountInWords(payment.amount)}</p>
        <p className="mt-3 text-[0.95rem] text-navy-900">
          Paid by <strong>{MODE_LABEL[payment.mode]}</strong>
          {payment.reference ? (
            <>
              {' '}
              · Ref <span className="num font-bold">{payment.reference}</span>
            </>
          ) : null}
        </p>
        {payment.note ? (
          <p className="mt-1 break-words text-[0.88rem] text-ink-soft">Note: {payment.note}</p>
        ) : null}
      </section>

      <section
        className="mx-5 mt-6 border-t border-dashed border-line-strong pt-5 sm:mx-7"
        aria-label="What this payment covers"
      >
        <p className="eyebrow">This payment covers</p>
        <ul className="mt-2 divide-y divide-line">
          {lines.map((line, i) => {
            const Icon = KIND_ICON[line.kind];
            return (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: a snapshot can repeat a label
                key={i}
                className="rise flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5"
                style={{ '--i': i + 2 } as CSSProperties}
              >
                <span className="min-w-0 font-semibold text-navy-900">{line.label}</span>
                <span className="flex items-center gap-3">
                  <Badge tone={KIND_TONE[line.kind]}>
                    <Icon size={12} aria-hidden />
                    {KIND_TEXT[line.kind]}
                  </Badge>
                  <Money paise={line.amount} className="min-w-16 text-right font-bold" />
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {status && !payment.voided ? (
        <section
          className="mx-5 mt-5 rounded-xl bg-paper-deep px-4 py-3.5 sm:mx-7"
          aria-label="Account status"
        >
          <p className="eyebrow">Account as on {formatDate(status.asOn)}</p>
          <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-display text-lg font-bold text-navy-900">
              {status.paidThrough ? (
                <>
                  Paid through <span className="highlight">{periodLabel(status.paidThrough)}</span>
                </>
              ) : (
                'No month fully paid yet'
              )}
            </p>
            {status.outstanding > 0 ? (
              <p className="font-bold text-pen-600">
                Balance due <Money paise={status.outstanding} />
              </p>
            ) : (
              <p className="font-bold text-leaf-600">
                {status.advance > 0 ? (
                  <>
                    Advance <Money paise={status.advance} />
                  </>
                ) : (
                  'No balance due'
                )}
              </p>
            )}
          </div>
        </section>
      ) : null}

      <footer className="mt-6 border-t border-line px-5 py-4 text-[0.78rem] text-ink-faint sm:px-7">
        <p>
          {payment.createdByName ? `Recorded by ${payment.createdByName}, ` : 'Recorded '}
          {formatInstant(payment.createdAt)}
        </p>
        <p>Computer-generated receipt. No signature needed.</p>
      </footer>
    </article>
  );
}
