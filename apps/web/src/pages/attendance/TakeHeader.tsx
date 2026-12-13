import { todayIST } from '@iqra/shared';
import { Check, CircleDashed, type LucideIcon, X } from 'lucide-react';
import { cn } from '@/lib/format';
import { dayLabel } from './monthGrid';
import type { Counts } from './takeState';

function Counter({
  icon: Icon,
  value,
  label,
  className,
}: {
  icon: LucideIcon;
  value: number;
  label: string;
  className: string;
}) {
  return (
    <div className={cn('rounded-xl border px-3 py-1.5', className)}>
      <div className="flex items-center gap-1.5">
        <Icon size={16} strokeWidth={3} aria-hidden />
        <span className="num text-[1.6rem] font-bold leading-none">{value}</span>
      </div>
      <p className="mt-0.5 text-[0.68rem] font-extrabold uppercase tracking-wider">{label}</p>
    </div>
  );
}

/**
 * Stays in view while the roster scrolls. On phones it parks directly under the app header (51px, which
 * is 3.2rem, plus the notch inset); from md up there is no phone header, so it sticks to the top.
 */
export function TakeHeader({
  batchName,
  date,
  counts,
}: {
  batchName: string;
  date: string;
  counts: Counts;
}) {
  const extra = [
    counts.late > 0 ? `${counts.late} late` : null,
    counts.excused > 0 ? `${counts.excused} excused` : null,
  ].filter(Boolean);
  return (
    <div className="sticky top-[calc(3.2rem+env(safe-area-inset-top))] z-20 -mx-4 border-b border-line bg-paper/95 px-4 pt-2.5 pb-3 backdrop-blur md:top-0 md:-mx-8 md:px-8">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="min-w-0 truncate font-display text-lg font-bold text-navy-900">
          {batchName}
        </h2>
        <p className="shrink-0 text-[0.82rem] font-semibold text-ink-soft">
          {dayLabel(date)}
          {date === todayIST() ? ' · Today' : ''}
        </p>
      </div>
      <div role="status" aria-atomic="true" className="mt-2 grid grid-cols-3 gap-2">
        <Counter
          icon={Check}
          value={counts.present}
          label="Present"
          className="border-leaf-100 bg-leaf-50 text-leaf-700"
        />
        <Counter
          icon={X}
          value={counts.absent}
          label="Absent"
          className="border-pen-100 bg-pen-50 text-pen-700"
        />
        <Counter
          icon={CircleDashed}
          value={counts.unmarked}
          label="Not marked"
          className="border-line-strong bg-card text-ink-soft"
        />
      </div>
      {extra.length > 0 ? (
        <p className="mt-1.5 text-[0.78rem] font-semibold text-ink-soft">
          Also saved earlier: {extra.join(', ')}
        </p>
      ) : null}
    </div>
  );
}
