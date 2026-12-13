import { type QueryClient, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

/** Which batches have been marked on a day. Refetched on every visit: another phone may have saved since. */
export const useOverview = (date: string) =>
  useQuery({
    queryKey: ['attendance', 'overview', date],
    queryFn: () => unwrap(api.attendance.overview.$get({ query: { date } })),
    staleTime: 0,
  });

export const rosterKey = (batchId: string, date: string) =>
  ['attendance', 'roster', batchId, date] as const;

/**
 * The roster being edited. It is fetched once per visit and never refetched behind the user's back:
 * returning from WhatsApp must not wipe marks that are not saved yet.
 */
export const useRoster = (batchId: string, date: string) =>
  useQuery({
    queryKey: rosterKey(batchId, date),
    queryFn: () => unwrap(api.attendance.roster.$get({ query: { batchId, date, slot: '1' } })),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

export const useStudentMonth = (studentId: string, month: string) =>
  useQuery({
    queryKey: ['attendance', 'student', studentId, month],
    queryFn: () =>
      unwrap(api.students[':id'].attendance.$get({ param: { id: studentId }, query: { month } })),
  });

/** 'YYYY-MM' of the current academic year's first month: the earliest month a family can browse back to. */
export const useYearStart = () =>
  useQuery({
    queryKey: ['attendance', 'academic-years'],
    queryFn: () => unwrap(api['academic-years'].$get()),
    select: ({ items }) => items.find((y) => y.isCurrent)?.startsOn.slice(0, 7),
    staleTime: 10 * 60_000,
  });

/** Saving a session changes the overview, every child's calendar and the Home dashboard. */
export const invalidateAttendance = (qc: QueryClient) =>
  Promise.all(
    [['attendance', 'overview'], ['attendance', 'student'], ['dashboard']].map((queryKey) =>
      qc.invalidateQueries({ queryKey }),
    ),
  );
