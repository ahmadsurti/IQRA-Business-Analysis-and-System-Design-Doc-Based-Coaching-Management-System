import { addMonths, currentPeriodIST, periodLabel } from '@iqra/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Async, Button, Card, Skeleton } from '@/ui';
import { AbsenceList } from './AbsenceList';
import { useStudentMonth, useYearStart } from './attendanceQueries';
import { MonthCalendar } from './MonthCalendar';
import { MonthSummary } from './MonthSummary';

function PanelSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading attendance">
      <Skeleton className="h-36 w-full rounded-(--radius-card)" />
      <Skeleton className="h-80 w-full rounded-(--radius-card)" />
    </div>
  );
}

/**
 * One student's month: summary, calendar and absent days. Used for any student by owner and staff
 * (the student's Attendance tab) and for the active child by a family. The server decides who may see whom.
 */
export function StudentAttendancePanel({ studentId }: { studentId: string }) {
  const current = currentPeriodIST();
  const [month, setMonth] = useState(current);
  const yearStart = useYearStart();
  // Nothing exists before the academic year began, and nothing exists yet for months to come.
  const floor = yearStart.data && yearStart.data < current ? yearStart.data : current;
  const query = useStudentMonth(studentId, month);
  const [name, ...rest] = periodLabel(month).split(' ');

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="secondary"
          icon
          aria-label="Previous month"
          disabled={month <= floor}
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft size={22} aria-hidden />
        </Button>
        <div className="text-center">
          <h2 className="font-display text-2xl font-bold text-navy-900" aria-live="polite">
            <span className="highlight">{name}</span> {rest.join(' ')}
          </h2>
          {month !== current ? (
            <button
              type="button"
              className="inline-flex min-h-9 items-center rounded-lg px-2 text-[0.82rem] font-bold text-navy-600 hover:bg-navy-50"
              onClick={() => setMonth(current)}
            >
              Back to this month
            </button>
          ) : null}
        </div>
        <Button
          variant="secondary"
          icon
          aria-label="Next month"
          disabled={month >= current}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight size={22} aria-hidden />
        </Button>
      </div>

      <Async query={query} skeleton={<PanelSkeleton />}>
        {(data) => (
          <>
            <MonthSummary totals={data.totals} />
            <Card>
              <MonthCalendar month={month} days={data.days} />
            </Card>
            <AbsenceList month={month} days={data.days} />
          </>
        )}
      </Async>
    </div>
  );
}
