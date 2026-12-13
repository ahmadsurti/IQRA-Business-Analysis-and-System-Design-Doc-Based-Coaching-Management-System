import { can, isValidDate, todayIST } from '@iqra/shared';
import { CalendarCheck } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useSession } from '@/lib/auth';
import {
  Async,
  Button,
  ButtonLink,
  EmptyState,
  Field,
  Input,
  PageHeader,
  SkeletonList,
} from '@/ui';
import { useOverview } from './attendanceQueries';
import { BatchCard } from './BatchCard';
import { dayLabel } from './monthGrid';

/** /attendance for owner and staff: every batch on one day, and where to take or review it. */
export default function AttendancePage() {
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const today = todayIST();
  const canPickPast = can(user.role, 'attendance:override');
  const asked = params.get('date');
  // Staff can only ever mark today, so the page is pinned to today for them instead of offering dead ends.
  const date = canPickPast && asked && isValidDate(asked) && asked <= today ? asked : today;
  const overview = useOverview(date);
  const canAddStudents = can(user.role, 'students:write');

  const setDate = (next: string) =>
    setParams(next === today ? {} : { date: next }, { replace: true });

  return (
    <>
      <PageHeader
        title="Attendance"
        highlight="Attendance"
        subtitle={`${dayLabel(date)}${date === today ? ' · Today' : ''}`}
        actions={
          date !== today ? (
            <Button variant="secondary" onClick={() => setDate(today)}>
              Back to today
            </Button>
          ) : null
        }
      />

      <Field
        label="Day"
        className="mb-5 max-w-sm"
        hint={
          canPickPast
            ? undefined
            : 'Staff can take attendance for today only. Ask the owner to correct an earlier day.'
        }
      >
        <Input
          type="date"
          value={date}
          max={today}
          disabled={!canPickPast}
          onChange={(e) => {
            const next = e.target.value;
            if (isValidDate(next) && next <= today) setDate(next);
          }}
        />
      </Field>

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
            <>
              <p className="mb-3 text-[0.88rem] font-semibold text-ink-soft">
                {batches.filter((b) => b.marked).length} of {batches.length} batches taken
              </p>
              <ul className="grid gap-4 md:grid-cols-2">
                {batches.map((b, i) => (
                  <BatchCard
                    key={b.batchId}
                    batch={b}
                    date={date}
                    canAddStudents={canAddStudents}
                    index={i}
                  />
                ))}
              </ul>
            </>
          )
        }
      </Async>
    </>
  );
}
