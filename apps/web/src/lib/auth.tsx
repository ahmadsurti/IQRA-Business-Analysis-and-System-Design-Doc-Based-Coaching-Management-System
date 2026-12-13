import type { MeResponse, StudentSummary } from '@iqra/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Navigate, useLocation } from 'react-router';
import { ApiError, api, unwrap } from './api';

export const ME_KEY = ['me'] as const;

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<MeResponse | null> => {
      try {
        return (await unwrap(api.auth.me.$get())) as MeResponse;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** The signed-in session. Only valid below <RequireAuth>. */
export function useSession(): MeResponse {
  const { data } = useMe();
  if (!data) throw new Error('useSession used outside an authenticated route');
  return data;
}

export function useLogout() {
  const qc = useQueryClient();
  return useCallback(async () => {
    try {
      await api.auth.logout.$post();
    } finally {
      qc.clear();
      qc.setQueryData(ME_KEY, null);
    }
  }, [qc]);
}

export type Role = MeResponse['user']['role'];

/** Redirects to /login when signed out and to /change-password while the password is temporary. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { data: me, isLoading, isError, refetch } = useMe();
  const location = useLocation();
  if (isLoading) return <Splash />;
  if (isError) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          <p className="font-display text-2xl font-bold text-navy-900">Can't reach IQRA</p>
          <p className="mt-2 text-ink-soft">Check your internet connection.</p>
          <button type="button" className="btn btn-primary mt-5" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!me)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (me.user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}

export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="text-center">
        <div className="font-display text-4xl font-black tracking-tight text-navy-900">
          <span className="highlight">IQRA</span>
        </div>
        <div className="spinner mt-6 text-navy-500" role="status" aria-label="Loading" />
      </div>
    </div>
  );
}

/** Renders `children` only for the listed roles; otherwise a friendly "not available" page. */
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useSession();
  if (!roles.includes(user.role)) return <NotAvailable />;
  return <>{children}</>;
}

/** Picks a different element per role (e.g. one URL, three screens). */
export function ByRole(props: { owner?: ReactNode; staff?: ReactNode; family?: ReactNode }) {
  const { user } = useSession();
  const el = props[user.role];
  return el ? el : <NotAvailable />;
}

export function NotAvailable() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <p className="font-display text-3xl font-bold text-navy-900">Not available</p>
      <p className="mt-2 text-ink-soft">This page is not part of your account.</p>
      <a href="/" className="btn btn-primary mt-6">
        Go to home
      </a>
    </div>
  );
}

// ---- family: which child is being viewed -------------------------------------------------
interface ActiveStudentValue {
  students: StudentSummary[];
  active: StudentSummary | null;
  setActiveId: (id: string) => void;
}
const ActiveStudentContext = createContext<ActiveStudentValue>({
  students: [],
  active: null,
  setActiveId: () => {},
});
const ACTIVE_KEY = 'iqra.activeStudent';

export function ActiveStudentProvider({ children }: { children: ReactNode }) {
  const { students } = useSession();
  const [id, setId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY));
  const active = students.find((s) => s.id === id) ?? students[0] ?? null;
  useEffect(() => {
    if (active) localStorage.setItem(ACTIVE_KEY, active.id);
  }, [active]);
  const value = useMemo(() => ({ students, active, setActiveId: setId }), [students, active]);
  return <ActiveStudentContext value={value}>{children}</ActiveStudentContext>;
}

/** Family screens: the child currently shown. Always null for owner/staff. */
export const useActiveStudent = () => useContext(ActiveStudentContext);
