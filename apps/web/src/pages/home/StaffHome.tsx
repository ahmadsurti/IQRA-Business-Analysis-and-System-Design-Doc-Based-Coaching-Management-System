import { formatDate } from '@iqra/shared';
import { CheckCircle2, ChevronRight, GraduationCap } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '@/lib/auth';
import { Async, Badge, ButtonLink, EmptyState, PageHeader, SectionTitle, SkeletonList } from '@/ui';
import { firstName, greeting, todayLabel } from './greeting';
import { useDraftExams } from './homeQueries';
import { LatestNotices } from './LatestNotices';
import { stagger } from './stagger';
import { TodayAttendance } from './TodayAttendance';

/** Exams that are still drafts: marks are being entered and nothing is published to families yet. */
function ExamsToMark() {
  const exams = useDraftExams();
  return (
    <section aria-label="Exams that need marks">
      <SectionTitle
        action={
          <Link
            to="/exams"
            className="inline-flex min-h-11 items-center text-[0.85rem] font-bold text-navy-600 hover:underline"
          >
            All exams
          </Link>
        }
      >
        Exams that need marks
      </SectionTitle>
      <Async query={exams} skeleton={<SkeletonList rows={2} />}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={26} />}
              title="All caught up"
              message="No exam is waiting for marks. When there is a test, set it up here and enter marks as they come in."
              action={
                <ButtonLink to="/exams/new" variant="secondary">
                  <GraduationCap size={18} aria-hidden /> New exam
                </ButtonLink>
              }
            />
          ) : (
            <ul className="space-y-3">
              {items.map((e, i) => {
                const pct =
                  e.studentCount > 0 ? Math.round((e.completeCount / e.studentCount) * 100) : 0;
                return (
                  <li key={e.id} className="rise" style={stagger(i)}>
                    <Link
                      to={`/exams/${e.id}`}
                      className="card block px-4 py-3.5 transition hover:-translate-y-0.5 hover:border-line-strong"
                    >
                      <span className="flex items-center gap-3">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-display text-lg font-bold text-navy-900">
                            {e.title}
                          </span>
                          <span className="block truncate text-[0.82rem] text-ink-soft">
                            {e.batchName} · held {formatDate(e.heldOn)}
                          </span>
                        </span>
                        <Badge tone="warn">Draft</Badge>
                        <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
                      </span>
                      <span className="mt-3 block">
                        <span className="mb-1 flex justify-between text-[0.78rem] font-semibold text-ink-soft">
                          <span>
                            {e.completeCount} of {e.studentCount} complete
                          </span>
                          <span className="num">{pct}%</span>
                        </span>
                        <span
                          className="block h-2 overflow-hidden rounded-full bg-paper-deep"
                          aria-hidden
                        >
                          <span
                            className="block h-full rounded-full bg-marigold-500"
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Async>
    </section>
  );
}

/** Staff Home: the classroom job first (attendance), then marks, then news. There is no money on this screen. */
export function StaffHome() {
  const { user } = useSession();
  const greet = greeting();
  return (
    <>
      <PageHeader
        title={`${greet}, ${firstName(user.name)}`}
        highlight={greet.split(' ').pop()}
        subtitle={todayLabel()}
      />
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          <TodayAttendance />
          <ExamsToMark />
        </div>
        <LatestNotices canPost />
      </div>
    </>
  );
}
