import { lazy, type ReactNode, Suspense } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router';
import { AppShell } from '@/layout/AppShell';
import { RouteError } from '@/layout/RouteError';
import { ByRole, RequireRole, Splash, useMe } from '@/lib/auth';

// Every page is a lazy default export so the first load stays small on a slow phone connection.
const Landing = lazy(() => import('@/pages/public/LandingPage'));
const Login = lazy(() => import('@/pages/public/LoginPage'));
const Install = lazy(() => import('@/pages/public/InstallPage'));
const ChangePassword = lazy(() => import('@/pages/account/ChangePasswordPage'));
const Account = lazy(() => import('@/pages/account/AccountPage'));
const Home = lazy(() => import('@/pages/home/HomePage'));
const NotFound = lazy(() => import('@/pages/NotFoundPage'));

const Students = lazy(() => import('@/pages/students/StudentsPage'));
const StudentNew = lazy(() => import('@/pages/students/StudentNewPage'));
const StudentImport = lazy(() => import('@/pages/students/StudentImportPage'));
const StudentDetail = lazy(() => import('@/pages/students/StudentDetailPage'));

const Fees = lazy(() => import('@/pages/fees/FeesPage'));
const FamilyFees = lazy(() => import('@/pages/fees/FamilyFeesPage'));
const FeesPay = lazy(() => import('@/pages/fees/FeesPayPage'));
const Payment = lazy(() => import('@/pages/fees/PaymentPage'));

const Attendance = lazy(() => import('@/pages/attendance/AttendancePage'));
const FamilyAttendance = lazy(() => import('@/pages/attendance/FamilyAttendancePage'));
const AttendanceTake = lazy(() => import('@/pages/attendance/AttendanceTakePage'));

const Exams = lazy(() => import('@/pages/exams/ExamsPage'));
const ExamNew = lazy(() => import('@/pages/exams/ExamNewPage'));
const ExamDetail = lazy(() => import('@/pages/exams/ExamDetailPage'));
const Results = lazy(() => import('@/pages/exams/ResultsPage'));

const Notices = lazy(() => import('@/pages/notices/NoticesPage'));
const NoticeNew = lazy(() => import('@/pages/notices/NoticeNewPage'));

const Settings = lazy(() => import('@/pages/settings/SettingsPage'));
const InstituteSettings = lazy(() => import('@/pages/settings/InstituteSettingsPage'));
const Batches = lazy(() => import('@/pages/settings/BatchesPage'));
const Staff = lazy(() => import('@/pages/settings/StaffPage'));
const Audit = lazy(() => import('@/pages/settings/AuditPage'));
const ExportData = lazy(() => import('@/pages/settings/ExportPage'));

const OWNER = ['owner'] as const;
const OWNER_STAFF = ['owner', 'staff'] as const;
const ALL = ['owner', 'staff', 'family'] as const;

const only = (roles: readonly ('owner' | 'staff' | 'family')[], el: ReactNode) => (
  <RequireRole roles={[...roles]}>{el}</RequireRole>
);

/** Public screens render their own chrome; show the splash while their chunk loads. */
const bare = (el: ReactNode) => <Suspense fallback={<Splash />}>{el}</Suspense>;

/** Signed-in area: redirect signed-out visitors, force the temporary-password change, then render the app shell. */
function ShellLayout() {
  const { data: me, isLoading } = useMe();
  const { pathname, search } = useLocation();
  if (isLoading) return <Splash />;
  if (!me) {
    // The landing page is the public face of "/"; everything else needs a session.
    if (pathname === '/') return bare(<Outlet />);
    return <Navigate to="/login" replace state={{ from: pathname + search }} />;
  }
  if (me.user.mustChangePassword) return <Navigate to="/change-password" replace />;
  return <AppShell />;
}

function HomeOrLanding() {
  const { data: me } = useMe();
  return me ? <Home /> : <Landing />;
}

function RequireSession({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  if (isLoading) return <Splash />;
  if (!me) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export const router = createBrowserRouter([
  {
    errorElement: <RouteError />,
    children: [
      { path: '/login', element: bare(<Login />) },
      { path: '/install', element: bare(<Install />) },
      {
        path: '/change-password',
        element: <RequireSession>{bare(<ChangePassword />)}</RequireSession>,
      },
      {
        element: <ShellLayout />,
        children: [
          { index: true, element: <HomeOrLanding /> },

          { path: 'students', element: only(OWNER_STAFF, <Students />) },
          { path: 'students/new', element: only(OWNER, <StudentNew />) },
          { path: 'students/import', element: only(OWNER, <StudentImport />) },
          { path: 'students/:id', element: only(OWNER_STAFF, <StudentDetail />) },

          { path: 'fees', element: <ByRole owner={<Fees />} family={<FamilyFees />} /> },
          { path: 'fees/pay', element: only(OWNER, <FeesPay />) },
          { path: 'payments/:id', element: only(['owner', 'family'], <Payment />) },

          {
            path: 'attendance',
            element: (
              <ByRole owner={<Attendance />} staff={<Attendance />} family={<FamilyAttendance />} />
            ),
          },
          { path: 'attendance/:batchId', element: only(OWNER_STAFF, <AttendanceTake />) },

          { path: 'exams', element: only(OWNER_STAFF, <Exams />) },
          { path: 'exams/new', element: only(OWNER_STAFF, <ExamNew />) },
          { path: 'exams/:id', element: only(OWNER_STAFF, <ExamDetail />) },
          { path: 'results', element: only(['family'], <Results />) },

          { path: 'notices', element: only(ALL, <Notices />) },
          { path: 'notices/new', element: only(OWNER_STAFF, <NoticeNew />) },

          { path: 'settings', element: only(OWNER, <Settings />) },
          { path: 'settings/institute', element: only(OWNER, <InstituteSettings />) },
          { path: 'settings/batches', element: only(OWNER, <Batches />) },
          { path: 'settings/staff', element: only(OWNER, <Staff />) },
          { path: 'settings/audit', element: only(OWNER, <Audit />) },
          { path: 'settings/export', element: only(OWNER, <ExportData />) },

          { path: 'account', element: <Account /> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
