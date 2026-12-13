import { isValidDate, todayIST } from '@iqra/shared';
import { useParams, useSearchParams } from 'react-router';
import { Async, PageHeader, SkeletonList } from '@/ui';
import { useRoster } from './attendanceQueries';
import { overviewPath } from './paths';
import { TakeSheet } from './TakeSheet';

/** /attendance/:batchId?date=YYYY-MM-DD — the phone, one-handed marking screen (owner and staff). */
export default function AttendanceTakePage() {
  const { batchId = '' } = useParams();
  const [params] = useSearchParams();
  const asked = params.get('date');
  const date = asked && isValidDate(asked) ? asked : todayIST();
  const roster = useRoster(batchId, date);
  const readOnly = roster.data?.editable === false;

  return (
    <>
      <PageHeader
        title={readOnly ? 'Attendance' : 'Take attendance'}
        highlight={readOnly ? 'Attendance' : 'attendance'}
        crumbs={[{ label: 'Attendance', to: overviewPath(date) }]}
      />
      <Async query={roster} skeleton={<SkeletonList rows={6} />}>
        {(data) => <TakeSheet key={`${data.batch.id}:${data.date}`} roster={data} />}
      </Async>
    </>
  );
}
