import type { StudentAttendance } from '@iqra/shared';
import { Card } from '@/ui';
import { STATUS } from './statusMeta';

function Tally({ status, value }: { status: 'P' | 'A' | 'L' | 'E'; value: number }) {
  const { label, icon: Icon, cell } = STATUS[status];
  return (
    <li className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${cell}`}>
      <Icon size={16} strokeWidth={3} aria-hidden />
      <span className="num text-xl leading-none font-bold">{value}</span>
      <span className="text-[0.8rem] font-bold">{label}</span>
    </li>
  );
}

/** The month in one glance: the percentage the server computed, and the days behind it. */
export function MonthSummary({ totals }: { totals: StudentAttendance['totals'] }) {
  const { P, A, L, E, percent } = totals;
  return (
    <Card>
      <p className="eyebrow">Attendance rate</p>
      <div className="mt-2 flex items-end gap-3">
        <span className="num text-[3rem] leading-none font-black text-navy-900">
          {percent === null ? '—' : `${percent}%`}
        </span>
        <span className="pb-1 text-[0.85rem] text-ink-soft">
          {percent === null
            ? 'No classes recorded yet'
            : `${P + L} of ${P + A + L} classes attended`}
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper-deep" aria-hidden>
        <div className="h-full rounded-full bg-leaf-500" style={{ width: `${percent ?? 0}%` }} />
      </div>
      <ul className="mt-4 flex flex-wrap gap-2">
        <Tally status="P" value={P} />
        <Tally status="A" value={A} />
        {L > 0 ? <Tally status="L" value={L} /> : null}
        {E > 0 ? <Tally status="E" value={E} /> : null}
      </ul>
      {L > 0 || E > 0 ? (
        <p className="mt-3 text-[0.8rem] text-ink-faint">
          Late counts as attended. Excused days are left out of the percentage.
        </p>
      ) : null}
    </Card>
  );
}
