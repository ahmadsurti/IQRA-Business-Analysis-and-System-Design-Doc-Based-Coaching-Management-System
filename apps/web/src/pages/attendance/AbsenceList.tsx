import { periodLabel, type StudentAttendance } from '@iqra/shared';
import { Check, X } from 'lucide-react';
import { Badge, Card } from '@/ui';
import { dayLabel } from './monthGrid';
import { stagger } from './stagger';

/** Days the child was marked absent in the month, newest first. */
export function AbsenceList({ month, days }: { month: string; days: StudentAttendance['days'] }) {
  // The API lists days oldest first.
  const absences = days.filter((d) => d.status === 'A').reverse();
  return (
    <section aria-labelledby="absence-title">
      <h2 id="absence-title" className="mb-3 font-display text-xl font-bold text-navy-900">
        Absent days
      </h2>
      {absences.length === 0 ? (
        <Card className="flex items-center gap-3 text-[0.95rem] font-semibold text-ink-soft">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-leaf-100 text-leaf-700">
            <Check size={18} strokeWidth={3} aria-hidden />
          </span>
          No absences recorded in {periodLabel(month)}.
        </Card>
      ) : (
        <ul className="card divide-line">
          {absences.map((d, i) => (
            <li
              key={`${d.date}-${d.batchName}-${d.title ?? ''}`}
              className="rise flex items-center justify-between gap-3 px-4 py-3"
              style={stagger(i)}
            >
              <div className="min-w-0">
                <p className="font-bold text-navy-900">{dayLabel(d.date)}</p>
                <p className="truncate text-[0.82rem] text-ink-soft">
                  {d.batchName}
                  {d.title ? ` · ${d.title}` : ''}
                </p>
              </div>
              <Badge tone="bad">
                <X size={13} strokeWidth={3} aria-hidden /> Absent
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
