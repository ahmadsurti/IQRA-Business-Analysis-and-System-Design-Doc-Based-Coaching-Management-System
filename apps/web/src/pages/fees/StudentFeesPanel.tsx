import { can, type FeeStatement, formatDate, periodLabel } from '@iqra/shared';
import { MessageCircle, Pencil, Plus, Receipt } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useSession } from '@/lib/auth';
import { cn, pluralize } from '@/lib/format';
import { waLink, waMessages } from '@/lib/whatsapp';
import {
  Async,
  Button,
  ButtonLink,
  EmptyState,
  ExternalLink,
  Money,
  SectionTitle,
  Skeleton,
  SkeletonList,
} from '@/ui';
import { ChangeFeeSheet } from './ChangeFeeSheet';
import { FeeLedger } from './FeeLedger';
import { useStatement } from './feeQueries';
import { useGuardian } from './guardian';
import { PaymentList } from './PaymentList';

function Figure({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('rounded-xl border border-line bg-card px-3.5 py-3', className)}>
      <p className="eyebrow">{label}</p>
      <p className="mt-1 text-2xl font-bold leading-none">{children}</p>
      {hint ? <p className="mt-1.5 text-[0.8rem] text-ink-soft">{hint}</p> : null}
    </div>
  );
}

function Headline({ statement }: { statement: FeeStatement }) {
  const { summary, plan } = statement;
  const owing = summary.outstanding > 0;
  const owingHint =
    summary.overdueMonths > 0 && summary.oldestOverdueOn
      ? `${pluralize(summary.overdueMonths, 'month')} overdue, since ${formatDate(summary.oldestOverdueOn)}`
      : 'Due now';
  return (
    <section
      aria-label="Fee summary"
      className="rise ruled rounded-(--radius-card) border border-line p-5 pl-12 shadow-(--shadow-card) sm:p-7 sm:pl-16"
    >
      <p className="eyebrow">Fees{plan ? ` · ${plan.academicYearLabel}` : ''}</p>
      <p className="mt-1 font-display text-[1.9rem] font-black leading-tight text-navy-900">
        {summary.paidThrough ? (
          <>
            Paid through <span className="highlight">{periodLabel(summary.paidThrough)}</span>
          </>
        ) : (
          'No month fully paid yet'
        )}
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <Figure
          label="Outstanding"
          className="col-span-2 sm:col-span-1"
          hint={owing ? owingHint : 'All clear'}
        >
          <Money paise={summary.outstanding} className={owing ? 'text-pen-600' : 'text-leaf-600'} />
        </Figure>
        {summary.advance > 0 ? (
          <Figure label="Paid in advance" hint="Counts towards upcoming months">
            <Money paise={summary.advance} className="text-leaf-600" />
          </Figure>
        ) : summary.nextDue ? (
          <Figure label="Next due" hint={`Due ${formatDate(summary.nextDue.dueOn)}`}>
            <Money paise={summary.nextDue.remaining} className="text-navy-900" />
          </Figure>
        ) : null}
        {plan ? (
          <Figure label="Monthly fee">
            <Money paise={plan.monthlyFee} className="text-navy-900" />
          </Figure>
        ) : null}
      </div>
    </section>
  );
}

function OwnerActions({
  statement,
  onChangeFee,
}: {
  statement: FeeStatement;
  onChangeFee: () => void;
}) {
  const { institute } = useSession();
  const { summary, student } = statement;
  const guardian = useGuardian(student.id, true);
  const reminder = waLink(
    guardian.phone,
    waMessages.feeReminder({
      parent: guardian.name,
      student: student.name,
      outstanding: summary.outstanding,
      overdueMonths: summary.overdueMonths,
      oldestOverdueOn: summary.oldestOverdueOn,
      institute: institute.name,
      upiId: institute.upiId,
    }),
  );
  return (
    <div className="flex flex-wrap gap-2">
      <ButtonLink to={`/fees/pay?student=${student.id}`} variant="accent">
        <Plus size={18} aria-hidden /> Record payment
      </ButtonLink>
      {summary.outstanding > 0 ? (
        <ExternalLink href={reminder} variant="whatsapp">
          <MessageCircle size={18} aria-hidden /> Send reminder
        </ExternalLink>
      ) : null}
      <Button variant="secondary" onClick={onChangeFee}>
        <Pencil size={18} aria-hidden /> Change monthly fee
      </Button>
    </div>
  );
}

/**
 * A student's money at a glance: paid-through, what is owed, the month-by-month ledger and every
 * receipt. Rendered in the owner's student "Fees" tab and on the family's Fees screen; only the
 * owner gets the action buttons.
 */
export function StudentFeesPanel({ studentId }: { studentId: string }) {
  const { user } = useSession();
  const isOwner = can(user.role, 'fees:manage');
  const [changing, setChanging] = useState(false);
  const query = useStatement(studentId);

  return (
    <Async
      query={query}
      skeleton={
        <div className="space-y-4" role="status" aria-label="Loading fees">
          <Skeleton className="h-44 w-full rounded-(--radius-card)" />
          <SkeletonList rows={4} />
        </div>
      }
    >
      {(statement) => (
        <div className="space-y-6">
          <Headline statement={statement} />
          {isOwner ? (
            <OwnerActions statement={statement} onChangeFee={() => setChanging(true)} />
          ) : null}

          {statement.lines.length > 0 ? (
            <FeeLedger statement={statement} isOwner={isOwner} />
          ) : (
            <EmptyState
              icon={<Receipt size={26} />}
              title="No fees set up yet"
              message={
                isOwner
                  ? 'Set a monthly fee and IQRA will create a charge for every month of the year.'
                  : 'The office has not set up fees for this year yet. Please ask them.'
              }
              action={
                isOwner ? (
                  <Button onClick={() => setChanging(true)}>Set monthly fee</Button>
                ) : undefined
              }
            />
          )}

          <section aria-label="Payments">
            <SectionTitle>Payments</SectionTitle>
            {statement.payments.length > 0 ? (
              <PaymentList payments={statement.payments} />
            ) : (
              <EmptyState
                icon={<Receipt size={26} />}
                title="No payments yet"
                message={
                  isOwner
                    ? 'Receipts appear here as soon as you record a payment.'
                    : 'Receipts appear here once the office records a payment.'
                }
                action={
                  isOwner ? (
                    <ButtonLink to={`/fees/pay?student=${studentId}`} variant="accent">
                      <Plus size={18} aria-hidden /> Record payment
                    </ButtonLink>
                  ) : undefined
                }
              />
            )}
          </section>

          {isOwner ? (
            <ChangeFeeSheet
              statement={statement}
              open={changing}
              onClose={() => setChanging(false)}
            />
          ) : null}
        </div>
      )}
    </Async>
  );
}
