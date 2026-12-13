import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

export const useAcademicYears = () =>
  useQuery({
    queryKey: ['settings', 'years'],
    queryFn: async () => (await unwrap(api['academic-years'].$get())).items,
  });

/** Batches of one year (archived ones included), or of the current year when `yearId` is omitted. */
export const useBatches = (yearId?: string) =>
  useQuery({
    queryKey: ['settings', 'batches', yearId ?? 'current'],
    queryFn: async () =>
      (await unwrap(api.batches.$get({ query: yearId ? { yearId } : {} }))).items,
  });

/** Owner and staff logins. Family logins belong to student profiles, and /users would return up to 200 of them. */
export const useStaff = () =>
  useQuery({
    queryKey: ['settings', 'users'],
    queryFn: async () => {
      const [owners, staff] = await Promise.all([
        unwrap(api.users.$get({ query: { role: 'owner' } })),
        unwrap(api.users.$get({ query: { role: 'staff' } })),
      ]);
      return [...owners.items, ...staff.items].sort((a, b) => a.name.localeCompare(b.name));
    },
  });

// A year or batch change moves batch lists, student labels and dues filters on other screens,
// so refresh everything that is on screen rather than guess which keys depend on it.
export const useRefreshAll = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
};
