import { periodLabel, type StudentAttendance, todayIST } from '@iqra/shared';
import { Minus } from 'lucide-react';
import { cn } from '@/lib/format';
import { buildMonthGrid, type DayCell, dayLabel, weekdayHeaders } from './monthGrid';
import { STATUS } from './statusMeta';

const NO_CLASS = 'border-transparent bg-paper-deep/70 text-ink-faint';

/** Spoken version of a day, e.g. "Mon, 7 Dec 2026: Maths Present, Science Absent". */
function spoken(cell: DayCell, today: string): string {
  const what =
    cell.marks.length > 1
      ? cell.marks.map((m) => `${m.batchName} ${STATUS[m.status].label}`).join(', ')
      : cell.state === 'none'
        ? 'No class'
        : cell.state === 'future'
          ? 'Upcoming'
          : STATUS[cell.state].label;
  return `${dayLabel(cell.date)}: ${what}${cell.date === today ? ' (today)' : ''}`;
}

function Day({ cell, today }: { cell: DayCell; today: string }) {
  const meta = cell.state === 'none' || cell.state === 'future' ? null : STATUS[cell.state];
  const Icon = meta?.icon;
  return (
    <div
      className={cn(
        'relative grid h-12 place-items-center rounded-lg border',
        meta
          ? meta.cell
          : cell.state === 'none'
            ? NO_CLASS
            : 'border-transparent text-ink-faint/70',
        cell.date === today && 'ring-2 ring-navy-700 ring-offset-1',
      )}
    >
      <span aria-hidden className="absolute top-1 left-1.5 text-[0.68rem] leading-none font-bold">
        {cell.day}
      </span>
      {Icon ? (
        <Icon size={18} strokeWidth={3} aria-hidden className="mt-2.5" />
      ) : cell.state === 'none' ? (
        <Minus size={14} aria-hidden className="mt-2.5" />
      ) : null}
      <span className="sr-only">{spoken(cell, today)}</span>
    </div>
  );
}

function Legend({ days }: { days: StudentAttendance['days'] }) {
  const seen = new Set(days.map((d) => d.status));
  return (
    <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[0.8rem] font-semibold text-ink-soft">
      {(['P', 'A', 'L', 'E'] as const)
        .filter((s) => s === 'P' || s === 'A' || seen.has(s))
        .map((s) => {
          const { label, icon: Icon, cell } = STATUS[s];
          return (
            <li key={s} className="flex items-center gap-1.5">
              <span className={cn('grid size-6 place-items-center rounded-md border', cell)}>
                <Icon size={14} strokeWidth={3} aria-hidden />
              </span>
              {label}
            </li>
          );
        })}
      <li className="flex items-center gap-1.5">
        <span className={cn('grid size-6 place-items-center rounded-md border', NO_CLASS)}>
          <Minus size={14} aria-hidden />
        </span>
        No class
      </li>
    </ul>
  );
}

/** A register page: weeks as rows, one cell per day, the pen mark inside it. A real table, so screen readers get rows and columns. */
export function MonthCalendar({ month, days }: { month: string; days: StudentAttendance['days'] }) {
  const today = todayIST();
  const headers = weekdayHeaders();
  const weeks = buildMonthGrid(month, days, today);
  return (
    <div>
      <table className="w-full table-fixed border-separate border-spacing-1">
        <caption className="sr-only">Attendance for {periodLabel(month)}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                scope="col"
                className="pb-1 text-center text-[0.68rem] font-bold tracking-wider text-ink-faint uppercase"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => {
            const weekKey = week.find(Boolean)?.date;
            return (
              <tr key={weekKey}>
                {week.map((cell, i) => (
                  <td key={cell?.date ?? `${weekKey}-${headers[i]}`} className="p-0">
                    {cell ? <Day cell={cell} today={today} /> : null}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <Legend days={days} />
    </div>
  );
}
