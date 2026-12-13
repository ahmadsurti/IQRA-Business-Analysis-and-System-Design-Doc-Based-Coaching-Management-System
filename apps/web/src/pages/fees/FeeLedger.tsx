import { type FeeStatement, formatDate, formatINR, type StatementLine } from '@iqra/shared';
import { AlertCircle, CalendarClock, Clock } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Badge, Money } from '@/ui';

function Status({ line }: { line: StatementLine }) {
  if (line.status === 'paid') {
    return (
      <span className="stamp stamp-good !border-2 !px-2 !py-0.5 !text-xs !tracking-widest">
        <span className="sr-only">Status: </span>Paid
      </span>
    );
  }
  if (line.status === 'partial') {
    return (
      <Badge tone={line.overdue ? 'bad' : 'warn'}>
        <Clock size={12} aria-hidden />
        Part-paid · {formatINR(line.remaining)} left
      </Badge>
    );
  }
  return line.overdue ? (
    <Badge tone="bad">
      <AlertCircle size={12} aria-hidden />
      Overdue
    </Badge>
  ) : (
    <Badge tone="info">
      <CalendarClock size={12} aria-hidden />
      Due
    </Badge>
  );
}

/** Month-by-month ledger for the academic year, plus (owner only) charges that were cancelled along the way. */
export function FeeLedger({ statement, isOwner }: { statement: FeeStatement; isOwner: boolean }) {
  const { lines, voidedCharges, plan } = statement;
  return (
    <section aria-label="Month by month">
      <h2 className="mb-3 font-display text-xl font-bold text-navy-900">
        Month by month
        {plan ? (
          <span className="ml-2 text-base font-semibold text-ink-faint">
            {plan.academicYearLabel}
          </span>
        ) : null}
      </h2>
      <ul className="card divide-line overflow-hidden">
        {lines.map((line, i) => (
          <li
            key={line.chargeId}
            className="rise px-4 py-3"
            style={{ '--i': Math.min(i, 8) } as CSSProperties}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <div className="min-w-0">
                <p className="font-bold text-navy-900">{line.label}</p>
                <p className="text-[0.8rem] text-ink-soft">Due {formatDate(line.dueOn)}</p>
              </div>
              <div className="flex items-center gap-3">
                <Status line={line} />
                <Money
                  paise={line.amount}
                  className="min-w-16 text-right text-lg font-bold text-navy-900"
                />
              </div>
            </div>
            {line.status === 'partial' ? (
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper-deep"
                role="img"
                aria-label={`${formatINR(line.paid)} of ${formatINR(line.amount)} paid`}
              >
                <div
                  className="h-full rounded-full bg-marigold-500"
                  style={{ width: `${Math.round((line.paid / line.amount) * 100)}%` }}
                />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {isOwner && voidedCharges.length > 0 ? (
        <details className="mt-3 rounded-xl border border-line bg-card px-4 py-3 text-[0.9rem]">
          <summary className="min-h-6 cursor-pointer font-bold text-ink-soft">
            Cancelled charges ({voidedCharges.length})
          </summary>
          <ul className="mt-2 divide-y divide-line">
            {voidedCharges.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                <span className="text-ink-soft">
                  {c.label} · due {formatDate(c.dueOn)}
                  {c.voidReason ? (
                    <span className="block text-[0.8rem] text-ink-faint">{c.voidReason}</span>
                  ) : null}
                </span>
                <Money paise={c.amount} className="font-bold text-ink-faint line-through" />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
