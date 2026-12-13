import { formatINR, periodLabel } from '@iqra/shared';
import { AlertTriangle, Plus, Receipt, Users, Wallet } from 'lucide-react';
import { cn, pluralize } from '@/lib/format';
import { Async, ButtonLink, EmptyState, PageHeader, SectionTitle, Skeleton, StatTile } from '@/ui';
import { DuesList } from './DuesList';
import { useDashboard } from './feeQueries';
import { PaymentList } from './PaymentList';

function StatsSkeleton() {
  return (
    <div
      className="grid grid-cols-2 gap-3 sm:grid-cols-3"
      role="status"
      aria-label="Loading totals"
    >
      {[0, 1, 2].map((i) => (
        <div key={i} className={cn('card card-pad', i === 0 && 'col-span-2 sm:col-span-1')}>
          <Skeleton className="h-3 w-24" />
          <Skeleton className="mt-3 h-8 w-32" />
          <Skeleton className="mt-3 h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

function Stats() {
  const dashboard = useDashboard();
  return (
    <Async query={dashboard} skeleton={<StatsSkeleton />}>
      {(d) => (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-1">
            <StatTile
              index={0}
              label={`Collected in ${periodLabel(d.month)}`}
              value={formatINR(d.collectedThisMonth)}
              tone="good"
              hint={`${formatINR(d.collectedToday)} today`}
              icon={<Wallet size={18} aria-hidden />}
            />
          </div>
          <StatTile
            index={1}
            label="Outstanding"
            value={formatINR(d.totalOutstanding)}
            tone={d.totalOutstanding > 0 ? 'bad' : 'good'}
            hint={`${pluralize(d.studentsWithDues, 'student')} with dues`}
            icon={<Receipt size={18} aria-hidden />}
          />
          <StatTile
            index={2}
            label="Overdue"
            value={d.overdueStudents}
            tone={d.overdueStudents > 0 ? 'bad' : 'good'}
            hint={d.overdueStudents === 1 ? 'student is late' : 'students are late'}
            icon={<AlertTriangle size={18} aria-hidden />}
          />
        </div>
      )}
    </Async>
  );
}

function RecentPayments() {
  const dashboard = useDashboard();
  return (
    <section aria-label="Recent payments" className="mt-9">
      <SectionTitle>Recent payments</SectionTitle>
      <Async query={dashboard}>
        {(d) =>
          d.recentPayments.length === 0 ? (
            <EmptyState
              icon={<Users size={26} />}
              title="No payments yet"
              message="Receipts show up here the moment you record a payment."
              action={
                <ButtonLink to="/fees/pay" variant="accent">
                  <Plus size={18} aria-hidden /> Record payment
                </ButtonLink>
              }
            />
          ) : (
            <PaymentList payments={d.recentPayments} showStudent />
          )
        }
      </Async>
    </section>
  );
}

/** The owner's money home: what came in, who owes, and a one-tap way to nudge or record. */
export default function FeesPage() {
  return (
    <>
      <PageHeader
        title="Fees and dues"
        highlight="dues"
        subtitle="Who has paid, who owes, and one tap to remind."
        actions={
          <ButtonLink to="/fees/pay" variant="accent">
            <Plus size={18} aria-hidden /> Record payment
          </ButtonLink>
        }
      />
      <Stats />
      <DuesList />
      <RecentPayments />
    </>
  );
}
