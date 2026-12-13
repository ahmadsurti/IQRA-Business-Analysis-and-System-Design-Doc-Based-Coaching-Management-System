import { can } from '@iqra/shared';
import { CalendarCheck, CheckCheck, ChevronRight, PenLine } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '@/lib/auth';
import { cn, pluralize } from '@/lib/format';
import { Async, Badge, ButtonLink, EmptyState, SectionTitle, SkeletonList } from '@/ui';
import { useAttendanceToday } from './homeQueries';
import { stagger } from './stagger';

/** One tappable row per batch: taken (see who was absent) or not yet (go and take it). Owner and staff. */
export function TodayAttendance() {
  const { user } = useSession();
  const overview = useAttendanceToday();

  return (
    <section aria-label="Attendance today">
      <SectionTitle
        action={
          <Link
            to="/attendance"
            className="inline-flex min-h-11 items-center text-[0.85rem] font-bold text-navy-600 hover:underline"
          >
            All batches
          </Link>
        }
      >
        Attendance today
      </SectionTitle>
      <Async query={overview} skeleton={<SkeletonList rows={3} />}>
        {({ batches }) =>
          batches.length === 0 ? (
            <EmptyState
              icon={<CalendarCheck size={26} />}
              title="No batches yet"
              message={
                can(user.role, 'settings:manage')
                  ? 'Add a batch and its students, then you can take attendance here every day.'
                  : 'Ask the owner to add a batch. Attendance will appear here.'
              }
              action={
                can(user.role, 'settings:manage') ? (
                  <ButtonLink to="/settings/batches">Add a batch</ButtonLink>
                ) : undefined
              }
            />
          ) : (
            <ul className="space-y-3">
              {batches.map((b, i) => (
                <li key={b.batchId} className="rise" style={stagger(i)}>
                  <Link
                    to={`/attendance/${b.batchId}`}
                    className="card flex min-h-[4.5rem] items-center gap-3 px-4 py-3 transition hover:-translate-y-0.5 hover:border-line-strong"
                  >
                    <span
                      className={cn(
                        'grid size-11 shrink-0 place-items-center rounded-full',
                        b.marked
                          ? 'bg-leaf-100 text-leaf-700'
                          : 'bg-marigold-100 text-marigold-700',
                      )}
                    >
                      {b.marked ? (
                        <CheckCheck size={22} aria-hidden />
                      ) : (
                        <PenLine size={22} aria-hidden />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-lg font-bold text-navy-900">
                        {b.name}
                      </span>
                      <span className="block text-[0.82rem] text-ink-soft">
                        {b.marked
                          ? [
                              `${b.present} present`,
                              `${b.absent} absent`,
                              b.late > 0 ? `${b.late} late` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : `${pluralize(b.studentCount, 'student')} · not taken yet`}
                      </span>
                    </span>
                    {b.marked ? (
                      <>
                        <Badge tone="good">Taken</Badge>
                        <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
                      </>
                    ) : (
                      <span className="btn btn-accent shrink-0" aria-hidden>
                        Take
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </Async>
    </section>
  );
}
