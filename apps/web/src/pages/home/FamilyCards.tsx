import { formatDate } from '@iqra/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowRight, CalendarCheck, Trophy, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/format';
import { useStatement } from '@/pages/fees/feeQueries';
import { Badge, ErrorState, Skeleton } from '@/ui';
import { attendanceLine, feeHeadline, formatPercent } from './familySummary';
import { useChildAttendance, useLatestResult } from './homeQueries';
import { stagger } from './stagger';

/** A summary that is one big link to its page. A failed load is its own card, so the buttons never sit inside a link. */
function SummaryCard<T>({
  query,
  to,
  label,
  icon,
  cta,
  index,
  className,
  corner,
  children,
}: {
  query: UseQueryResult<T>;
  to: string;
  label: string;
  icon: ReactNode;
  cta: string;
  index: number;
  className?: string;
  /** Replaces the icon in the top corner once data has loaded. */
  corner?: (data: T) => ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <Link
      to={to}
      className={cn(
        'card card-pad rise group flex flex-col transition duration-150 hover:-translate-y-0.5 hover:border-line-strong',
        className,
      )}
      style={stagger(index)}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="eyebrow">{label}</span>
        {(query.isSuccess ? corner?.(query.data) : null) ?? (
          <span className="text-ink-faint">{icon}</span>
        )}
      </span>
      <span className="mt-3 block flex-1">
        {query.isPending ? (
          <span className="block space-y-2.5" role="status" aria-label="Loading">
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </span>
        ) : (
          children(query.data)
        )}
      </span>
      <span className="mt-4 inline-flex items-center gap-1 text-[0.85rem] font-bold text-navy-600 group-hover:text-navy-800">
        {cta}{' '}
        <ArrowRight size={16} aria-hidden className="transition group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

const TONE = { good: 'text-leaf-600', bad: 'text-pen-600', neutral: 'text-navy-900' } as const;

export function FeesCard({ studentId }: { studentId: string }) {
  const statement = useStatement(studentId);
  return (
    <SummaryCard
      query={statement}
      to="/fees"
      label="Fees"
      icon={<Wallet size={20} aria-hidden />}
      cta="See fee account"
      index={0}
      // The rubber stamp replaces the icon once the account is square.
      corner={(s) =>
        feeHeadline(s.summary, s.plan !== null).settled ? (
          <span className="stamp stamp-good -my-1.5 px-2.5 py-0.5 text-base">Paid</span>
        ) : null
      }
    >
      {(s) => {
        const f = feeHeadline(s.summary, s.plan !== null);
        return (
          <>
            <span className={cn('num block text-[1.65rem] font-bold leading-tight', TONE[f.tone])}>
              {f.headline}
            </span>
            {f.detail ? (
              <span className="mt-1.5 block text-[0.88rem] text-ink-soft">{f.detail}</span>
            ) : null}
          </>
        );
      }}
    </SummaryCard>
  );
}

const DOT = {
  P: { word: 'Present', cls: 'bg-leaf-100 text-leaf-700' },
  A: { word: 'Absent', cls: 'bg-pen-100 text-pen-700' },
  L: { word: 'Late', cls: 'bg-marigold-100 text-marigold-700' },
  E: { word: 'Excused', cls: 'bg-paper-deep text-ink-soft' },
} as const;

export function AttendanceCard({ studentId }: { studentId: string }) {
  const attendance = useChildAttendance(studentId);
  return (
    <SummaryCard
      query={attendance}
      to="/attendance"
      label="Attendance this month"
      icon={<CalendarCheck size={20} aria-hidden />}
      cta="See attendance"
      index={1}
    >
      {({ totals, days }) =>
        totals.percent === null ? (
          <span className="block text-[0.95rem] text-ink-soft">
            No classes have been marked yet this month.
          </span>
        ) : (
          <>
            <span className="num block text-[1.65rem] font-bold leading-tight text-navy-900">
              {formatPercent(totals.percent)}
            </span>
            <span className="mt-1.5 block text-[0.88rem] text-ink-soft">
              {attendanceLine(totals)}
            </span>
            <ul className="mt-3 flex gap-1.5" aria-label="Last 7 classes">
              {days.slice(-7).map((d, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: two sessions of one batch can share a date and have no title
                <li key={i} className="flex flex-col items-center gap-0.5">
                  <span
                    role="img"
                    aria-label={`${formatDate(d.date)}: ${DOT[d.status].word}`}
                    title={`${formatDate(d.date)} · ${d.batchName}: ${DOT[d.status].word}`}
                    className={cn(
                      'grid size-8 place-items-center rounded-full text-[0.72rem] font-extrabold',
                      DOT[d.status].cls,
                    )}
                  >
                    {d.status}
                  </span>
                  <span className="num text-[0.65rem] font-semibold text-ink-faint" aria-hidden>
                    {Number(d.date.slice(8))}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )
      }
    </SummaryCard>
  );
}

export function ResultCard({ studentId, className }: { studentId: string; className?: string }) {
  const result = useLatestResult(studentId);
  return (
    <SummaryCard
      query={result}
      to="/results"
      label="Latest result"
      icon={<Trophy size={20} aria-hidden />}
      cta="See all results"
      index={2}
      className={className}
    >
      {(r) =>
        r === null ? (
          <span className="block text-[0.95rem] text-ink-soft">
            No results have been published yet. They will appear here.
          </span>
        ) : (
          <>
            <span className="block truncate font-display text-lg font-bold text-navy-900">
              {r.exam.title}
            </span>
            <span className="mt-1 flex items-center gap-2.5">
              <span className="num text-[1.65rem] font-bold leading-tight text-navy-900">
                {r.percent === null ? '—' : formatPercent(r.percent)}
              </span>
              <Badge tone={r.rank === null ? 'neutral' : 'info'}>
                {r.rank === null ? 'Not ranked' : `Rank ${r.rank} of ${r.rankedOf}`}
              </Badge>
            </span>
            <span className="mt-1.5 block text-[0.88rem] text-ink-soft">
              {r.total} of {r.maxTotal} marks · {formatDate(r.exam.heldOn)}
            </span>
          </>
        )
      }
    </SummaryCard>
  );
}
