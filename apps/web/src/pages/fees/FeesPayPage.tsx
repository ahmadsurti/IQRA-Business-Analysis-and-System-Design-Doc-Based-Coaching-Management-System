import { useSearchParams } from 'react-router';
import { Button, ErrorState, PageHeader, Skeleton } from '@/ui';
import { useStatement } from './feeQueries';
import { PaymentForm } from './PaymentForm';
import { StudentPicker } from './StudentPicker';

/** /fees/pay?student=<id>: choose who paid (unless the link already says), then record what they paid. */
export default function FeesPayPage() {
  const [params, setParams] = useSearchParams();
  const studentId = params.get('student') ?? '';
  const statement = useStatement(studentId || undefined);
  const chooseAgain = () => setParams({}, { replace: true });

  return (
    <>
      <PageHeader
        title="Record payment"
        highlight="payment"
        subtitle="Amount, date, how they paid. A receipt is made for you."
        crumbs={[{ label: 'Fees', to: '/fees' }]}
      />
      <div className="mx-auto max-w-xl">
        {studentId === '' ? (
          <StudentPicker onPick={(id) => setParams({ student: id }, { replace: true })} />
        ) : statement.isPending ? (
          <div className="space-y-4" role="status" aria-label="Loading student">
            <Skeleton className="h-36 w-full rounded-(--radius-card)" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : statement.isError ? (
          <div className="space-y-3">
            <ErrorState error={statement.error} onRetry={() => void statement.refetch()} />
            <Button variant="secondary" block onClick={chooseAgain}>
              Choose another student
            </Button>
          </div>
        ) : (
          <PaymentForm key={studentId} statement={statement.data} onChangeStudent={chooseAgain} />
        )}
      </div>
    </>
  );
}
