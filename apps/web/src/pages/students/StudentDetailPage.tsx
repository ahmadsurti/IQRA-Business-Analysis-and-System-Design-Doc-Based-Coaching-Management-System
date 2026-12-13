import { can, type StudentDetail } from '@iqra/shared';
import { Pencil, Receipt, UserX } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ApiError } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { StudentAttendancePanel } from '@/pages/attendance/StudentAttendancePanel';
import { StudentResultsPanel } from '@/pages/exams/StudentResultsPanel';
import { StudentFeesPanel } from '@/pages/fees/StudentFeesPanel';
import {
  Avatar,
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  PageHeader,
  Segmented,
  Skeleton,
  useTabParam,
} from '@/ui';
import { EditStudentSheet } from './EditStudentSheet';
import { useStudent } from './queries';
import { StudentOverview } from './StudentOverview';

const ALL_TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'fees', label: 'Fees' },
  { value: 'attendance', label: 'Attendance' },
  { value: 'results', label: 'Results' },
] as const;
type Tab = (typeof ALL_TABS)[number]['value'];

const crumbs = [{ label: 'Students', to: '/students' }];

function Identity({ student: s }: { student: StudentDetail }) {
  return (
    <div className="-mt-2 mb-5 flex items-center gap-3">
      <Avatar name={s.name} size="lg" />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num text-lg font-bold text-navy-900">{s.admissionNo}</span>
          <Badge tone={s.status === 'active' ? 'good' : 'neutral'}>
            {s.status === 'active' ? 'Active' : 'Inactive'}
          </Badge>
        </p>
        <p className="truncate text-[0.9rem] text-ink-soft">
          {s.batches.length > 0 ? s.batches.map((b) => b.name).join(', ') : 'No batch'}
        </p>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading student">
      <PageHeader title="Student" crumbs={crumbs} />
      <div className="-mt-2 mb-5 flex items-center gap-3">
        <Skeleton className="size-14 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <Skeleton className="mb-4 h-11 w-full max-w-sm rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-48 rounded-(--radius-card)" />
        <Skeleton className="h-48 rounded-(--radius-card)" />
      </div>
    </div>
  );
}

/** /students/:id for owner and staff. Staff get a read-only profile with no money. */
export default function StudentDetailPage() {
  const { id = '' } = useParams();
  const { user } = useSession();
  const canWrite = can(user.role, 'students:write');
  const showFees = can(user.role, 'fees:manage');
  const student = useStudent(id);
  const tabs = ALL_TABS.filter((t) => t.value !== 'fees' || showFees);
  const [tab, setTab] = useTabParam<Tab>(
    tabs.map((t) => t.value),
    'overview',
  );
  const [editing, setEditing] = useState(false);

  if (student.isPending) return <Loading />;
  if (student.isError) {
    const gone =
      student.error instanceof ApiError &&
      (student.error.status === 404 || student.error.status === 403);
    return (
      <>
        <PageHeader title="Student" crumbs={crumbs} />
        {gone ? (
          <EmptyState
            icon={<UserX size={26} />}
            title="We can't find that student"
            message="The link may be old, or the student may have been removed."
            action={<ButtonLink to="/students">Back to students</ButtonLink>}
          />
        ) : (
          <ErrorState error={student.error} onRetry={() => void student.refetch()} />
        )}
      </>
    );
  }

  const s = student.data;
  return (
    <>
      <PageHeader
        title={s.name}
        highlight={s.name.split(/\s+/)[0]}
        crumbs={crumbs}
        actions={
          canWrite ? (
            <>
              <ButtonLink to={`/fees/pay?student=${s.id}`} variant="accent">
                <Receipt size={18} aria-hidden /> Record payment
              </ButtonLink>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil size={18} aria-hidden /> Edit
              </Button>
            </>
          ) : undefined
        }
      />
      <Identity student={s} />

      <Segmented
        label="Student sections"
        options={[...tabs]}
        value={tab}
        onChange={setTab}
        // Four tabs must fit a 375px phone without a scrollbar.
        className="mb-5 [&>button]:px-2.5"
      />

      <div role="tabpanel" aria-label={tabs.find((t) => t.value === tab)?.label}>
        {tab === 'overview' ? (
          <StudentOverview
            student={s}
            canWrite={canWrite}
            showFees={showFees}
            onOpenFees={() => setTab('fees')}
          />
        ) : null}
        {tab === 'fees' && showFees ? <StudentFeesPanel studentId={s.id} /> : null}
        {tab === 'attendance' ? <StudentAttendancePanel studentId={s.id} /> : null}
        {tab === 'results' ? <StudentResultsPanel studentId={s.id} /> : null}
      </div>

      {editing ? <EditStudentSheet student={s} onClose={() => setEditing(false)} /> : null}
    </>
  );
}
