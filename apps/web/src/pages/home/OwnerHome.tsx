import { periodLabel } from '@iqra/shared';
import { ArrowRight, CalendarCheck, CheckCircle2, Megaphone, UserPlus, Wallet } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '@/lib/auth';
import { cn } from '@/lib/format';
import { useDashboard } from '@/pages/fees/feeQueries';
import { Async, ButtonLink, Card, Money, PageHeader, Skeleton, StatTile } from '@/ui';
import { firstName, greeting, todayLabel } from './greeting';
import { LatestNotices } from './LatestNotices';
import { stagger } from './stagger';
import { TodayAttendance } from './TodayAttendance';

const ACTIONS = [
  { to: '/fees/pay', label: 'Record payment', icon: Wallet, lead: true },
  { to: '/students/new', label: 'Add student', icon: UserPlus },
  { to: '/notices/new', label: 'Post notice', icon: Megaphone },
  { to: '/attendance', label: 'Take attendance', icon: CalendarCheck },
] as const;

/** The four things the owner does most, one tap each. Recording a payment leads: it is the job that pays the bills. */
function QuickActions() {
  return (
    <nav aria-label="Quick actions" className="mb-7">
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {ACTIONS.map((a, i) => (
          <li key={a.to} className="rise" style={stagger(i)}>
            <Link
              to={a.to}
              className={cn(
                'flex min-h-24 flex-col justify-between gap-3 rounded-(--radius-card) border p-3.5 transition duration-150 hover:-translate-y-0.5 active:translate-y-px',
                'lead' in a
                  ? 'border-navy-900 bg-navy-800 text-white shadow-(--shadow-press) hover:bg-navy-700'
                  : 'card hover:border-line-strong',
              )}
            >
              <span
                className={cn(
                  'grid size-10 place-items-center rounded-xl',
                  'lead' in a
                    ? 'bg-marigold-500 text-navy-900'
                    : 'bg-marigold-100 text-marigold-700',
                )}
              >
                <a.icon size={20} aria-hidden />
              </span>
              <span className="text-[0.95rem] font-bold leading-tight">{a.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function MoneySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3" role="status" aria-label="Loading fees">
      <div className="card card-pad space-y-3">
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-8 w-3/4" />
      </div>
      <div className="card card-pad space-y-3">
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-8 w-3/4" />
      </div>
      <div className="card card-pad col-span-2 space-y-3 md:col-span-1">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-8 w-1/2" />
      </div>
    </div>
  );
}

/** Today's and this month's collection, and the one number that needs a nudge: who is overdue. */
function MoneyOverview() {
  const dashboard = useDashboard();
  return (
    <section aria-label="Fees" className="mb-8">
      <Async query={dashboard} skeleton={<MoneySkeleton />}>
        {(d) => (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <StatTile
              index={0}
              label="Today"
              value={<Money paise={d.collectedToday} />}
              hint="Collected so far today"
            />
            <StatTile
              index={1}
              label="This month"
              value={<Money paise={d.collectedThisMonth} />}
              hint={`Collected in ${periodLabel(d.month)}`}
            />
            <Card className="rise col-span-2 md:col-span-1" style={stagger(2)}>
              <span className="eyebrow">Overdue fees</span>
              {d.overdueStudents > 0 ? (
                <>
                  <p className="num mt-2 text-[1.9rem] font-bold leading-none text-pen-600">
                    {d.overdueStudents}
                    <span className="ml-2 font-sans text-base font-semibold tracking-normal text-ink-soft">
                      {d.overdueStudents === 1 ? 'student' : 'students'}
                    </span>
                  </p>
                  <p className="mt-2 text-[0.8rem] font-medium text-ink-soft">
                    <Money paise={d.totalOutstanding} className="font-bold text-navy-900" /> still
                    to collect
                  </p>
                  <ButtonLink to="/fees" block className="mt-4">
                    See who owes <ArrowRight size={18} aria-hidden />
                  </ButtonLink>
                </>
              ) : (
                <>
                  <p className="mt-2 flex items-center gap-2 font-display text-xl font-bold text-leaf-600">
                    <CheckCircle2 size={22} aria-hidden /> Nobody is overdue
                  </p>
                  <p className="mt-2 text-[0.8rem] font-medium text-ink-soft">
                    {d.totalOutstanding > 0 ? (
                      <>
                        <Money paise={d.totalOutstanding} className="font-bold text-navy-900" /> is
                        due today.
                      </>
                    ) : (
                      'Every fee due so far has been paid.'
                    )}
                  </p>
                  <ButtonLink to="/fees" variant="secondary" block className="mt-4">
                    Open fees <ArrowRight size={18} aria-hidden />
                  </ButtonLink>
                </>
              )}
            </Card>
          </div>
        )}
      </Async>
    </section>
  );
}

/** Owner's Home: act first (quick actions), then know where things stand. */
export function OwnerHome() {
  const { user } = useSession();
  const greet = greeting();
  return (
    <>
      <PageHeader
        title={`${greet}, ${firstName(user.name)}`}
        highlight={greet.split(' ').pop()}
        subtitle={todayLabel()}
      />
      <QuickActions />
      <MoneyOverview />
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <TodayAttendance />
        <LatestNotices canPost />
      </div>
    </>
  );
}
