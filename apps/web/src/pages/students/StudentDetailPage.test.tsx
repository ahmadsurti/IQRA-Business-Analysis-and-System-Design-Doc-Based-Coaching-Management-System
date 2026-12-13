import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import StudentDetailPage from './StudentDetailPage';

const { detailGet, feesGet, session } = vi.hoisted(() => ({
  detailGet: vi.fn(),
  feesGet: vi.fn(),
  session: { role: 'owner' as 'owner' | 'staff' },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { students: { ':id': { $get: detailGet, fees: { $get: feesGet } } } },
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: { id: 'u1', role: session.role, name: 'Me', loginId: 'me', mustChangePassword: false },
    institute: { name: 'IQRA Coaching' },
    students: [],
  }),
}));
// The three panels belong to the fees, attendance and exams screens and have their own tests.
vi.mock('@/pages/fees/StudentFeesPanel', () => ({
  StudentFeesPanel: () => <p>Fees panel</p>,
}));
vi.mock('@/pages/attendance/StudentAttendancePanel', () => ({
  StudentAttendancePanel: () => <p>Attendance panel</p>,
}));
vi.mock('@/pages/exams/StudentResultsPanel', () => ({
  StudentResultsPanel: () => <p>Results panel</p>,
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const detail = (over: object = {}) => ({
  id: 's1',
  admissionNo: 'IQ0001',
  name: 'Aarav Sharma',
  status: 'active',
  batches: [{ id: 'b1', name: 'Std 9' }],
  gender: 'male',
  dob: null,
  school: null,
  address: null,
  fatherName: 'Rajesh Sharma',
  fatherPhone: '9876543210',
  motherName: null,
  motherPhone: null,
  altPhone: null,
  primaryContact: 'father',
  joinedOn: '2026-09-02',
  notes: null,
  loginId: 'IQ0001',
  enrollments: [
    {
      id: 'e1',
      batchId: 'b1',
      batchName: 'Std 9',
      academicYearLabel: '2026-27',
      status: 'active',
      joinedOn: '2026-09-02',
    },
  ],
  ...over,
});

const statement = {
  student: { id: 's1', admissionNo: 'IQ0001', name: 'Aarav Sharma', status: 'active', batches: [] },
  plan: {
    monthlyFee: 150000,
    firstPeriod: '2026-09',
    lastPeriod: '2027-03',
    academicYearLabel: '2026-27',
  },
  summary: { outstanding: 300000, advance: 0, paidThrough: null },
  lines: [],
  voidedCharges: [],
  payments: [],
  institute: { name: 'IQRA Coaching', phone: null, address: null, upiId: null },
};

function renderPage(url = '/students/s1') {
  const router = createMemoryRouter(
    [
      { path: '/students/:id', element: <StudentDetailPage /> },
      { path: '/students', element: <p>Students list</p> },
    ],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}

beforeEach(() => {
  session.role = 'owner';
  detailGet.mockReset();
  feesGet.mockReset();
  detailGet.mockReturnValue(reply(200, detail()));
  feesGet.mockReturnValue(reply(200, statement));
});

describe('StudentDetailPage', () => {
  it('gives the owner every tab, the fee plan and the profile actions', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Aarav Sharma' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Overview',
      'Fees',
      'Attendance',
      'Results',
    ]);
    expect(await screen.findByText('₹1,500')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Record payment/ })).toHaveAttribute(
      'href',
      '/fees/pay?student=s1',
    );
    expect(screen.getByRole('button', { name: /Edit/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument();
    // a back link on phones and a breadcrumb on wider screens
    for (const link of screen.getAllByRole('link', { name: /Students/ })) {
      expect(link).toHaveAttribute('href', '/students');
    }
  });

  it('switches tabs and keeps the tab in the address', async () => {
    const { router, user } = renderPage();
    await screen.findByRole('heading', { name: 'Aarav Sharma' });
    await user.click(screen.getByRole('tab', { name: 'Fees' }));
    expect(await screen.findByText('Fees panel')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?tab=fees');
    await user.click(screen.getByRole('tab', { name: 'Results' }));
    expect(await screen.findByText('Results panel')).toBeInTheDocument();
  });

  it('shows staff a read-only profile with no money, no fees tab and no owner actions', async () => {
    session.role = 'staff';
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Aarav Sharma' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Overview',
      'Attendance',
      'Results',
    ]);
    expect(screen.queryByRole('link', { name: /Record payment/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change batch/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument();
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
    expect(feesGet).not.toHaveBeenCalled();
  });

  it('does not let staff reach the fees panel through the address', async () => {
    session.role = 'staff';
    renderPage('/students/s1?tab=fees');
    await screen.findByRole('heading', { name: 'Aarav Sharma' });
    expect(screen.queryByText('Fees panel')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  });

  it('marks an inactive student', async () => {
    detailGet.mockReturnValue(reply(200, detail({ status: 'inactive' })));
    renderPage();
    expect(await screen.findByText('Inactive')).toBeInTheDocument();
  });

  it('shows a friendly page, not an error, when the student does not exist', async () => {
    detailGet.mockReturnValue(
      reply(404, { error: { code: 'NOT_FOUND', message: 'Student not found' } }),
    );
    renderPage('/students/nope');
    expect(await screen.findByText("We can't find that student")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to students' })).toHaveAttribute(
      'href',
      '/students',
    );
  });

  it('offers a retry when the profile fails to load for another reason', async () => {
    detailGet.mockReturnValue(
      reply(500, { error: { code: 'INTERNAL', message: 'Something went wrong' } }),
    );
    renderPage();
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
    expect(screen.queryByText("We can't find that student")).not.toBeInTheDocument();
  });
});
