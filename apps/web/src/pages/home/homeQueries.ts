import { currentPeriodIST } from '@iqra/shared';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

// There is no single dashboard endpoint: Home composes the per-module ones, all under ['dashboard', ...]
// so a mutation anywhere can refresh the whole page with one invalidate. The figures staff and owners
// act on (who is marked, who needs marks, what was posted) refetch on every visit, because they
// change on someone else's phone.

/** Which batches have attendance for today (the server decides what "today" is). Owner and staff. */
export const useAttendanceToday = () =>
  useQuery({
    queryKey: ['dashboard', 'attendance', 'today'],
    queryFn: () => unwrap(api.attendance.overview.$get({ query: {} })),
    staleTime: 0,
  });

/** Exams still being marked. Owner and staff. */
export const useDraftExams = () =>
  useQuery({
    queryKey: ['dashboard', 'exams', 'draft'],
    queryFn: async () => (await unwrap(api.exams.$get({ query: { status: 'draft' } }))).items,
    staleTime: 0,
  });

/** The newest few notices anyone can see. Expired ones (owner/staff only) are not news. */
export const useLatestNotices = () =>
  useQuery({
    queryKey: ['dashboard', 'notices'],
    queryFn: () => unwrap(api.notices.$get()),
    select: ({ items }) => items.filter((n) => !n.expired).slice(0, 3),
    staleTime: 0,
  });

/** This month's attendance for one child. */
export const useChildAttendance = (studentId: string) => {
  const month = currentPeriodIST();
  return useQuery({
    queryKey: ['dashboard', 'attendance', 'student', studentId, month],
    queryFn: () =>
      unwrap(api.students[':id'].attendance.$get({ param: { id: studentId }, query: { month } })),
  });
};

/** The child's most recent published result, or null when nothing has been published. */
export const useLatestResult = (studentId: string) =>
  useQuery({
    queryKey: ['dashboard', 'results', studentId],
    queryFn: () => unwrap(api.students[':id'].results.$get({ param: { id: studentId } })),
    select: ({ items }) => items[0] ?? null,
  });
