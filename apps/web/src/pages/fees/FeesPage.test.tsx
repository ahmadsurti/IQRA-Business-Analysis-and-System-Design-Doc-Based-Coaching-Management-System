import type { DuesRow, FeeDashboard, MeResponse, PaymentRecord } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import FeesPage from './FeesPage';

const { duesGet, dashboardGet } = vi.hoisted(() => ({ duesGet: vi.fn(), dashboardGet: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { fees: { dues: { $get: duesGet }, dashboard: { $get: dashboardGet } } },
}));
vi.mock('@/lib/auth', () => ({
  useSession: (): MeResponse => ({
    user: { id: 'u1', role: 'owner', name: 'Owner', loginId: 'x', mustChangePassword: false },
    institute: {
      name: 'IQRA Coaching',
      tagline: null,
      phone: null,
      address: null,
      receiptPrefix: 'IQ',
      admissionPrefix: 'IQ',
      feeDueDay: 5,
      upiId: 'iqra@upi',
    },
    students: [],
  }),
}));

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

const due = (over: Partial<DuesRow> & Pick<DuesRow, 'studentId' | 'name'>): DuesRow => ({
  admissionNo: `IQ-${over.studentId}`,
  batches: ['Class 8'],
  outstanding: 150000,
  overdueMonths: 1,
  oldestOverdueOn: '2026-11-05',
  paidThrough: null,
  advance: 0,
  contactName: 'Parent',
  contactPhone: '9876543210',
  ...over,
});
const dues = {
  items: [
    due({
      studentId: 'a',
      name: 'Asha Rao',
      outstanding: 1000000,
      overdueMonths: 2,
      oldestOverdueOn: '2026-10-05',
    }),
    due({
      studentId: 'b',
      name: 'Bilal Khan',
      outstanding: 900000,
      overdueMonths: 3,
      oldestOverdueOn: '2026-09-05',
    }),
    due({ studentId: 'c', name: 'Chetan Mehta', contactPhone: null, batches: ['Class 10'] }),
  ],
  totals: { outstanding: 1350000, students: 3 },
};

const payment = (over: Partial<PaymentRecord>): PaymentRecord => ({
  id: 'p1',
  receiptNo: 'IQ-0001',
  studentId: 'a',
  studentName: 'Asha Rao',
  admissionNo: 'IQ-a',
  amount: 150000,
  paidOn: '2026-12-10',
  mode: 'cash',
  reference: null,
  note: null,
  allocation: [],
  createdAt: '2026-12-10T05:00:00.000Z',
  createdByName: 'Owner',
  voided: false,
  voidedAt: null,
  voidReason: null,
  ...over,
});
const dashboard: FeeDashboard = {
  today: '2026-12-13',
  month: '2026-12',
  collectedToday: 50000,
  collectedThisMonth: 450000,
  totalOutstanding: 1350000,
  studentsWithDues: 3,
  overdueStudents: 2,
  recentPayments: [
    payment({}),
    payment({ id: 'p2', receiptNo: 'IQ-0002', amount: 99900, voided: true }),
  ],
};

function renderPage() {
  const router = createMemoryRouter([{ path: '/fees', element: <FeesPage /> }], {
    initialEntries: ['/fees'],
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const names = () =>
  screen
    .getAllByRole('link', { name: /outstanding/ })
    .map((l) => within(l).getByText(/Asha|Bilal|Chetan/).textContent);

beforeEach(() => {
  vi.clearAllMocks();
  duesGet.mockResolvedValue(ok(dues));
  dashboardGet.mockResolvedValue(ok(dashboard));
});

describe('FeesPage', () => {
  it('leads with the money in, the money owed and who is late', async () => {
    renderPage();
    expect(await screen.findByText('Collected in Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('₹4,500')).toBeInTheDocument();
    expect(screen.getByText('₹500 today')).toBeInTheDocument();
    expect(screen.getByText('3 students with dues')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Record payment' })).toHaveAttribute(
      'href',
      '/fees/pay',
    );
    expect(screen.getByRole('link', { name: 'Record payment for Bilal Khan' })).toHaveAttribute(
      'href',
      '/fees/pay?student=b',
    );
  });

  it('lists dues oldest first and links each row to the student fees', async () => {
    renderPage();
    await screen.findByText('Bilal Khan');
    expect(names()).toEqual(['Bilal Khan', 'Asha Rao', 'Chetan Mehta']);
    expect(screen.getByText('3 months overdue')).toBeInTheDocument();
    const row = screen.getByRole('link', { name: /^Bilal Khan/ });
    expect(row).toHaveAttribute('href', '/students/b?tab=fees');
  });

  it('reminds on WhatsApp, or explains why it cannot', async () => {
    renderPage();
    await screen.findByText('Bilal Khan');
    const remind = screen.getByRole('link', { name: 'Remind Bilal Khan on WhatsApp' });
    const href = remind.getAttribute('href') ?? '';
    expect(href).toContain('https://wa.me/919876543210?text=');
    expect(decodeURIComponent(href)).toContain('₹9,000');

    const noPhone = screen.getByText(/No phone number saved/);
    expect(noPhone).toBeInTheDocument();
    const disabled = screen.getByRole('button', { name: 'Remind Chetan Mehta on WhatsApp' });
    expect(disabled).toBeDisabled();
    expect(disabled).toHaveAttribute('aria-describedby', noPhone.id);
  });

  it('sorts, filters by batch and searches', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Bilal Khan');

    await user.click(screen.getByRole('tab', { name: 'Largest due' }));
    expect(names()).toEqual(['Asha Rao', 'Bilal Khan', 'Chetan Mehta']);

    await user.selectOptions(screen.getByLabelText('Batch'), 'Class 10');
    expect(names()).toEqual(['Chetan Mehta']);
    expect(screen.getByText(/1 student ·/)).toHaveTextContent('₹1,500');

    await user.selectOptions(screen.getByLabelText('Batch'), '');
    await user.type(screen.getByLabelText(/Search by name/), 'asha');
    expect(names()).toEqual(['Asha Rao']);
  });

  it('offers to clear filters when nothing matches', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(/Search by name/), 'zzz');
    expect(await screen.findByText('No matching students')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('Bilal Khan')).toBeInTheDocument();
  });

  it('shows recent payments as links, with voided ones struck and stamped', async () => {
    renderPage();
    const void2 = await screen.findByRole('link', { name: /IQ-0002/ });
    expect(void2).toHaveAttribute('href', '/payments/p2');
    expect(within(void2).getByText('Void')).toBeInTheDocument();
    expect(within(void2).getByText('₹999')).toHaveClass('line-through');
    expect(within(screen.getByRole('link', { name: /IQ-0001/ })).queryByText('Void')).toBeNull();
  });

  it('celebrates when nobody owes anything', async () => {
    duesGet.mockResolvedValue(ok({ items: [], totals: { outstanding: 0, students: 0 } }));
    renderPage();
    expect(await screen.findByText('Nobody owes anything')).toBeInTheDocument();
  });

  it('lets the owner retry when the dues cannot load', async () => {
    duesGet.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Bilal Khan')).toBeInTheDocument();
  });
});
