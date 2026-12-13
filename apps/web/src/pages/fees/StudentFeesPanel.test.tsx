import type { FeeStatement, MeResponse, StatementLine } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import { StudentFeesPanel } from './StudentFeesPanel';

const { statementGet, studentGet, planPut, session } = vi.hoisted(() => ({
  statementGet: vi.fn(),
  studentGet: vi.fn(),
  planPut: vi.fn(),
  session: { role: 'owner' as 'owner' | 'family' },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    students: {
      ':id': { $get: studentGet, fees: { $get: statementGet }, 'fee-plan': { $put: planPut } },
    },
  },
}));
vi.mock('@/lib/auth', () => ({
  useSession: (): MeResponse => ({
    user: { id: 'u1', role: session.role, name: 'U', loginId: 'x', mustChangePassword: false },
    institute: {
      name: 'IQRA Coaching',
      tagline: null,
      phone: null,
      address: null,
      receiptPrefix: 'IQ',
      admissionPrefix: 'IQ',
      feeDueDay: 5,
      upiId: null,
    },
    students: [],
  }),
}));

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const FEE = 150000;
const line = (period: string, label: string, paid: number, overdue: boolean): StatementLine => ({
  chargeId: `c-${period}`,
  period,
  label,
  dueOn: `${period}-05`,
  amount: FEE,
  paid,
  remaining: FEE - paid,
  status: paid === FEE ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
  overdue,
});
const statement: FeeStatement = {
  student: { id: 's1', admissionNo: 'IQ0007', name: 'Aarav Shah', status: 'active', batches: [] },
  plan: {
    id: 'pl1',
    academicYearId: 'y1',
    academicYearLabel: '2026-27',
    monthlyFee: FEE,
    firstPeriod: '2026-10',
    lastPeriod: '2027-03',
  },
  summary: {
    totalCharged: FEE * 4,
    dueToDate: FEE * 3,
    paid: FEE + 50000,
    outstanding: FEE * 3 - FEE - 50000,
    advance: 0,
    paidThrough: '2026-10',
    overdueMonths: 2,
    oldestOverdueOn: '2026-11-05',
    nextDue: { dueOn: '2026-11-05', label: 'Nov 2026', remaining: 100000 },
  },
  lines: [
    line('2026-10', 'Oct 2026', FEE, false),
    line('2026-11', 'Nov 2026', 50000, true),
    line('2026-12', 'Dec 2026', 0, true),
    line('2027-01', 'Jan 2027', 0, false),
  ],
  voidedCharges: [
    { id: 'v1', label: 'Jan 2027', amount: 140000, dueOn: '2027-01-05', voidReason: 'Fee changed' },
  ],
  payments: [
    {
      id: 'p1',
      receiptNo: 'IQ-0001',
      studentId: 's1',
      studentName: 'Aarav Shah',
      admissionNo: 'IQ0007',
      amount: FEE + 50000,
      paidOn: '2026-11-20',
      mode: 'cash',
      reference: null,
      note: null,
      allocation: [],
      createdAt: '2026-11-20T05:00:00.000Z',
      createdByName: 'Owner',
      voided: false,
      voidedAt: null,
      voidReason: null,
    },
  ],
  institute: { name: 'IQRA Coaching', phone: null, address: null, upiId: null },
};

function renderPanel() {
  const router = createMemoryRouter([{ path: '/', element: <StudentFeesPanel studentId="s1" /> }]);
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

beforeEach(() => {
  vi.clearAllMocks();
  session.role = 'owner';
  statementGet.mockResolvedValue(ok(statement));
  studentGet.mockResolvedValue(
    ok({
      primaryContact: 'mother',
      fatherName: null,
      fatherPhone: null,
      motherName: 'Sana Shah',
      motherPhone: '9123456780',
      altPhone: null,
    }),
  );
});

describe('StudentFeesPanel', () => {
  it('says what is paid through and what is owed', async () => {
    renderPanel();
    const summary = await screen.findByRole('region', { name: 'Fee summary' });
    expect(within(summary).getByText('Oct 2026')).toHaveClass('highlight');
    expect(within(summary).getByText('₹2,500')).toBeInTheDocument();
    expect(within(summary).getByText(/2 months overdue, since 5 Nov 2026/)).toBeInTheDocument();
  });

  it('reads the ledger month by month with a word for every state', async () => {
    renderPanel();
    const ledger = await screen.findByRole('region', { name: 'Month by month' });
    const rows = within(ledger).getAllByRole('listitem');
    expect(within(rows[0] as HTMLElement).getByText('Paid')).toBeInTheDocument();
    expect(within(rows[1] as HTMLElement).getByText(/Part-paid · ₹1,000 left/)).toBeInTheDocument();
    expect(within(rows[2] as HTMLElement).getByText('Overdue')).toBeInTheDocument();
    expect(within(rows[3] as HTMLElement).getByText('Due')).toBeInTheDocument();
  });

  it('gives the owner the actions, and the receipts link to their pages', async () => {
    renderPanel();
    expect(await screen.findByRole('link', { name: /Record payment/ })).toHaveAttribute(
      'href',
      '/fees/pay?student=s1',
    );
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /Send reminder/ }).getAttribute('href')).toContain(
        'wa.me/919123456780',
      ),
    );
    expect(screen.getByRole('button', { name: /Change monthly fee/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /IQ-0001/ })).toHaveAttribute('href', '/payments/p1');
    expect(screen.getByText('Cancelled charges (1)')).toBeInTheDocument();
  });

  it('is read-only for the family', async () => {
    session.role = 'family';
    renderPanel();
    await screen.findByRole('region', { name: 'Fee summary' });
    expect(screen.getByRole('link', { name: /IQ-0001/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Record payment/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Send reminder/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change monthly fee/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cancelled charges/)).not.toBeInTheDocument();
    expect(studentGet).not.toHaveBeenCalled();
  });

  it('changes the monthly fee from a chosen month and explains what stays untouched', async () => {
    planPut.mockResolvedValue(
      ok({ ...statement, plan: { ...statement.plan, monthlyFee: 180000 } }),
    );
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole('button', { name: /Change monthly fee/ }));

    const sheet = await screen.findByRole('dialog', { name: 'Change monthly fee' });
    expect(within(sheet).getByText(/Months already paid in full never change/)).toBeInTheDocument();
    // Oct is paid in full, so the choices start at the first month that is not.
    const months = within(sheet)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(months[0]).toBe('Nov 2026');

    const fee = within(sheet).getByLabelText(/New monthly fee/);
    expect(fee).toHaveValue('1500');
    await user.clear(fee);
    await user.type(fee, '1800');
    await user.selectOptions(within(sheet).getByLabelText(/Applies from/), '2027-01');
    await user.click(within(sheet).getByRole('button', { name: 'Save new fee' }));

    await waitFor(() =>
      expect(planPut).toHaveBeenCalledWith({
        param: { id: 's1' },
        json: { monthlyFee: 180000, effectiveFrom: '2027-01' },
      }),
    );
    expect(await screen.findByText('Monthly fee is now ₹1,800 from Jan 2027.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows empty states with a next step when nothing is set up', async () => {
    statementGet.mockResolvedValue(
      ok({
        ...statement,
        plan: null,
        lines: [],
        payments: [],
        voidedCharges: [],
        summary: { ...statement.summary, paidThrough: null, outstanding: 0, nextDue: null },
      }),
    );
    renderPanel();
    expect(await screen.findByText('No fees set up yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set monthly fee' })).toBeInTheDocument();
    expect(screen.getByText('No payments yet')).toBeInTheDocument();
  });
});
