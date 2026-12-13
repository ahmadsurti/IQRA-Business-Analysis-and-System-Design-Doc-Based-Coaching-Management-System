import type { AttendanceOverview } from '@iqra/shared';
import { CheckCheck, Eye, PenLine } from 'lucide-react';
import { cn, pluralize } from '@/lib/format';
import { Badge, ButtonLink } from '@/ui';
import { takePath } from './paths';
import { stagger } from './stagger';

export type OverviewBatch = AttendanceOverview['batches'][number];

/**
 * Marks can outnumber the roster (a student who has left keeps their old mark), so the gap is clamped
 * and the bar is measured against whichever is larger.
 */
export function batchProgress(b: OverviewBatch) {
  const marked = b.present + b.absent + b.late + b.excused;
  return {
    marked,
    unmarked: Math.max(0, b.studentCount - marked),
    base: Math.max(b.studentCount, marked),
  };
}

function Figure({ value, label, className }: { value: number; label: string; className: string }) {
  return (
    <p className={cn('rounded-xl px-2 py-2 text-center', className)}>
      <span className="num block text-[1.7rem] leading-none font-bold">{value}</span>
      <span className="mt-1 block text-[0.68rem] font-extrabold tracking-wider uppercase">
        {label}
      </span>
    </p>
  );
}

/** One batch on one day: what has been marked, and the big button to take or review it. */
export function BatchCard({
  batch,
  date,
  canAddStudents,
  index,
}: {
  batch: OverviewBatch;
  date: string;
  canAddStudents: boolean;
  index: number;
}) {
  const { unmarked, base } = batchProgress(batch);
  const share = (n: number) => `${(n / base) * 100}%`;
  const extras = [
    batch.late > 0 ? `${batch.late} late` : null,
    batch.excused > 0 ? `${batch.excused} excused` : null,
  ].filter(Boolean);

  return (
    <li className="card card-pad rise flex flex-col" style={stagger(index)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-bold text-navy-900">{batch.name}</h2>
          <p className="text-[0.85rem] text-ink-soft">{pluralize(batch.studentCount, 'student')}</p>
        </div>
        {batch.marked ? (
          <Badge tone="good">
            <CheckCheck size={13} aria-hidden /> Taken
          </Badge>
        ) : (
          <Badge tone="warn">
            <PenLine size={13} aria-hidden /> Not taken
          </Badge>
        )}
      </div>

      {batch.marked && base > 0 ? (
        <div className="mt-4">
          <div className="grid grid-cols-3 gap-2">
            <Figure value={batch.present} label="Present" className="bg-leaf-50 text-leaf-700" />
            <Figure value={batch.absent} label="Absent" className="bg-pen-50 text-pen-700" />
            <Figure
              value={unmarked}
              label="Not marked"
              className={
                unmarked > 0 ? 'bg-marigold-50 text-marigold-700' : 'bg-paper-deep text-ink-soft'
              }
            />
          </div>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-paper-deep" aria-hidden>
            <span className="bg-leaf-500" style={{ width: share(batch.present) }} />
            <span className="bg-pen-500" style={{ width: share(batch.absent) }} />
            <span
              className="bg-marigold-500"
              style={{ width: share(batch.late + batch.excused) }}
            />
          </div>
          {extras.length > 0 ? (
            <p className="mt-2 text-[0.8rem] font-semibold text-ink-soft">
              Also marked: {extras.join(', ')}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-auto pt-4">
        {batch.studentCount === 0 ? (
          canAddStudents ? (
            <ButtonLink to="/students/new" variant="secondary" size="lg" block>
              Add students to this batch
            </ButtonLink>
          ) : (
            <p className="rounded-xl bg-paper-deep px-4 py-3 text-center text-[0.9rem] text-ink-soft">
              No students yet. Ask the owner to add some.
            </p>
          )
        ) : (
          <ButtonLink
            to={takePath(batch.batchId, date)}
            variant={batch.marked ? 'secondary' : 'primary'}
            size="lg"
            block
          >
            {batch.marked ? <Eye size={20} aria-hidden /> : <PenLine size={20} aria-hidden />}
            {batch.marked ? 'Review' : 'Take attendance'}
          </ButtonLink>
        )}
      </div>
    </li>
  );
}
