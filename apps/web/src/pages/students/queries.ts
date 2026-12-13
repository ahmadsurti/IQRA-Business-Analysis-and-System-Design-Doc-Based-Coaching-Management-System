import {
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

export const PAGE_SIZE = 50;

export interface StudentFilter {
  q: string;
  batchId: string;
  status: 'active' | 'inactive' | 'all';
}

/** Same key as the fee screens use for a student, so the profile and the fees tab share one request. */
export const useStudent = (id: string) =>
  useQuery({
    queryKey: ['students', 'detail', id],
    queryFn: () => unwrap(api.students[':id'].$get({ param: { id } })),
  });

/** "Load more" paging over `GET /students` (limit/offset, `total` tells when to stop). */
export const useStudentList = ({ q, batchId, status }: StudentFilter) =>
  useInfiniteQuery({
    queryKey: ['students', 'list', { q, batchId, status }],
    initialPageParam: 0,
    // Typing in the search box keeps the old list on screen until the new one arrives.
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.students.$get({
          query: {
            q,
            batchId,
            status: status === 'all' ? '' : status,
            limit: String(PAGE_SIZE),
            offset: String(pageParam),
          },
        }),
      ),
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });

// Admitting, importing, moving between batches or deactivating changes who is on every roster and
// every fee screen, so refresh all of them rather than guess which depend on it.
export const refreshPeople = (qc: QueryClient) =>
  Promise.all(
    ['students', 'fees', 'dashboard', 'settings', 'attendance', 'exams'].map((module) =>
      qc.invalidateQueries({ queryKey: [module] }),
    ),
  );
