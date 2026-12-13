import { type QueryClient, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

export const examKey = (id: string) => ['exams', 'detail', id] as const;

/** `batchId` '' means every batch (the server reads a blank filter as "not set"). */
export const useExamList = (batchId: string) =>
  useQuery({
    queryKey: ['exams', 'list', batchId],
    queryFn: async () => (await unwrap(api.exams.$get({ query: { batchId } }))).items,
  });

/**
 * The marks grid is seeded from this once per visit. A background refetch must never replace what is
 * being typed, and the header must not drift from the grid, so it only changes when this page saves.
 */
export const useExamDetail = (id: string) =>
  useQuery({
    queryKey: examKey(id),
    queryFn: () => unwrap(api.exams[':id'].$get({ param: { id } })),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

export const useExamResults = (id: string) =>
  useQuery({
    queryKey: ['exams', 'results', id],
    queryFn: () => unwrap(api.exams[':id'].results.$get({ param: { id } })),
  });

/** Published exams only; the server never sends a family anything else. */
export const useStudentResults = (studentId: string) =>
  useQuery({
    queryKey: ['exams', 'student', studentId],
    queryFn: async () =>
      (await unwrap(api.students[':id'].results.$get({ param: { id: studentId } }))).items,
  });

/**
 * Creating, marking, publishing or deleting an exam changes the lists, the ranks, every child's results
 * and the Home cards. The exam's own detail is skipped: the caller already holds the fresh copy, and a
 * refetch must not replace the grid a person is typing into.
 */
export const refreshExams = (qc: QueryClient) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: ['exams'], predicate: (q) => q.queryKey[1] !== 'detail' }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
  ]);
