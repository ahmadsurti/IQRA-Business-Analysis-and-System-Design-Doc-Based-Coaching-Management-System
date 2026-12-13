import { type QueryClient, useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

export const feeKeys = {
  statement: (studentId: string) => ['fees', 'statement', studentId] as const,
  payment: (id: string) => ['fees', 'payment', id] as const,
  dues: ['fees', 'dues'] as const,
  dashboard: ['fees', 'dashboard'] as const,
};

/** Collected / outstanding figures and the latest payments (owner only). */
export const useDashboard = () =>
  useQuery({
    queryKey: feeKeys.dashboard,
    queryFn: () => unwrap(api.fees.dashboard.$get()),
  });

/** Everyone who owes something right now (owner only). The list is small, so it is filtered locally. */
export const useDues = () =>
  useQuery({
    queryKey: feeKeys.dues,
    queryFn: () => unwrap(api.fees.dues.$get({ query: {} })),
  });

/** The student's fee statement. Owner and the student's own family may read it. */
export const useStatement = (studentId: string | undefined) =>
  useQuery({
    queryKey: feeKeys.statement(studentId ?? ''),
    queryFn: () => unwrap(api.students[':id'].fees.$get({ param: { id: studentId as string } })),
    enabled: Boolean(studentId),
  });

/** A payment, a void or a fee change moves dues, student lists and the home dashboard. */
export const invalidateMoney = (qc: QueryClient) =>
  Promise.all(
    ['fees', 'students', 'dashboard'].map((module) => qc.invalidateQueries({ queryKey: [module] })),
  );
