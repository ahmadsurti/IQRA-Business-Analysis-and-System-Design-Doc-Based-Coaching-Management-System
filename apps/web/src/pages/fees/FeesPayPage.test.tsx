import type { FeeStatement, StatementLine } from '@iqra/shared';
import { todayIST } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import FeesPayPage from './FeesPayPage';

const { statementGet, studentsGet, paymentsPost } = vi.hoisted(() => ({
  statementGet: vi.fn(),
  studentsGet: vi.fn(),
  paymentsPost: vi.fn(),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    students: { $get: studentsGet, ':id': { fees: { $get: statementGet } } },
    payments: { $post: paymentsPost },
  },
}));

const ok = (body: unknown, status = 200) => ({ ok: true, status, json: async () => body });
const fail = (status: number, code: string, message: string, fields?: Record<string, string>) => ({
  ok: false,
  status,
  json: async () => ({ error: { code, message, fields } }),
});

const FEE = 150000;
const line = (label: string, period: string): StatementLine => ({
  chargeId: `c-${period}`,
  period,
  label,
  dueOn: `${period}-05`,
  amount: FEE,
  paid: 0,
  remaining: FEE,
  status: 'unpaid',
  overdue: false,
});
const statement: FeeStatement = {
  student: {
    id: 's1',
    admissionNo: 'IQ0007',
    name: 'Aarav Shah',
    status: 'active',
    batches: [{ id: 'b1', name: 'Class 8' }],
  },
  plan: null,
  summary: {
    totalCharged: FEE * 3,
    dueToDate: FEE * 2,
    paid: 0,
    outstanding: FEE * 2,
    advance: 0,
    paidThrough: null,
    overdueMonths: 2,
    oldestOverdueOn: '2026-10-05',
    nextDue: { dueOn: '2026-10-05', label: 'Oct 2026', remaining: FEE },
  },
  lines: [line('Oct 2026', '2026-10'), line('Nov 2026', '2026-11'), line('Dec 2026', '2026-12')],
  voidedCharges: [],
  payments: [],
  institute: { name: 'IQRA', phone: null, address: null, upiId: null },
};

function renderPage(url = '/fees/pay?student=s1') {
  const router = createMemoryRouter(
    [
      { path: '/fees/pay', element: <FeesPayPage /> },
      { path: '/fees', element: <p>Fees home</p> },
      { path: '/payments/:id', element: <p>Receipt page</p> },
      { path: '/students/:id', element: <p>Student page</p> },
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
  return router;
}

const amountInput = () => screen.findByLabelText(/Amount received/);

beforeEach(() => {
  vi.clearAllMocks();
  statementGet.mockResolvedValue(ok(statement));
});

describe('FeesPayPage', () => {
  it('shows the account summary and fills the amount from a quick chip', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('Aarav Shah')).toBeInTheDocument();
    expect(screen.getByText(/2 months overdue since 5 Oct 2026/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Full dues/ }));

    expect(await amountInput()).toHaveValue('3000');
    const preview = screen.getByRole('region', { name: 'What this payment covers' });
    expect(within(preview).getByText('Oct 2026')).toBeInTheDocument();
    expect(within(preview).getByText('Nov 2026')).toBeInTheDocument();
    expect(within(preview).getAllByText(/paid in full/)).toHaveLength(2);
  });

  it('previews a part payment and advance as the amount changes', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await amountInput(), '2250');
    const preview = screen.getByRole('region', { name: 'What this payment covers' });
    expect(within(preview).getByText(/part-paid/)).toHaveTextContent('₹750 still due');

    await user.clear(await amountInput());
    await user.type(await amountInput(), '5000');
    expect(
      within(screen.getByRole('region', { name: 'What this payment covers' })).getByText(/Advance/),
    ).toHaveTextContent('Advance ₹500');
  });

  it('asks for an amount before sending anything', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Record payment' }));
    expect(
      await screen.findByText('Enter the amount received, for example 1500'),
    ).toBeInTheDocument();
    expect(paymentsPost).not.toHaveBeenCalled();
  });

  it('sends the payment as the shared schema defines it and opens the receipt', async () => {
    paymentsPost.mockResolvedValue(
      ok({ payment: { id: 'p9', receiptNo: 'IQ-0009' }, summary: statement.summary }, 201),
    );
    const user = userEvent.setup();
    renderPage();

    await user.type(await amountInput(), '1500');
    await user.click(screen.getByRole('tab', { name: 'UPI' }));
    await user.type(screen.getByLabelText(/UPI reference/), '4821');
    await user.click(screen.getByRole('button', { name: 'Record ₹1,500 payment' }));

    expect(await screen.findByText('Receipt page')).toBeInTheDocument();
    expect(paymentsPost).toHaveBeenCalledWith({
      json: {
        studentId: 's1',
        amount: 150000,
        paidOn: todayIST(),
        mode: 'upi',
        reference: '4821',
        note: null,
      },
    });
    expect(screen.getByText('Receipt IQ-0009 recorded.')).toBeInTheDocument();
  });

  it('explains a duplicate-guard refusal and keeps what was typed', async () => {
    paymentsPost.mockResolvedValue(
      fail(
        409,
        'DUPLICATE_PAYMENT',
        'This looks like a double entry: receipt IQ-0007 has the same student',
      ),
    );
    const user = userEvent.setup();
    renderPage();
    await user.type(await amountInput(), '1500');
    await user.click(screen.getByRole('button', { name: 'Record ₹1,500 payment' }));

    const dialog = await screen.findByRole('dialog', { name: 'Looks like a double entry' });
    expect(within(dialog).getByText(/receipt IQ-0007/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /See recent receipts/ })).toHaveAttribute(
      'href',
      '/students/s1?tab=fees',
    );

    await user.click(within(dialog).getByRole('button', { name: 'Go back and edit' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await amountInput()).toHaveValue('1500');
    expect(screen.queryByText('Receipt page')).not.toBeInTheDocument();
  });

  it('shows the server message next to the field it is about', async () => {
    paymentsPost.mockResolvedValue(
      fail(422, 'VALIDATION', 'Payment date cannot be more than 5 years ago', {
        paidOn: 'Payment date cannot be more than 5 years ago',
      }),
    );
    const user = userEvent.setup();
    renderPage();
    await user.type(await amountInput(), '1500');
    await user.click(screen.getByRole('button', { name: 'Record ₹1,500 payment' }));
    expect(
      await screen.findByText('Payment date cannot be more than 5 years ago'),
    ).toBeInTheDocument();
  });

  it('lets the owner pick a student when the link names none', async () => {
    studentsGet.mockResolvedValue(
      ok({
        items: [
          {
            id: 's1',
            admissionNo: 'IQ0007',
            name: 'Aarav Shah',
            status: 'active',
            batches: [{ id: 'b1', name: 'Class 8' }],
            outstanding: FEE * 2,
          },
        ],
        total: 1,
      }),
    );
    const user = userEvent.setup();
    const router = renderPage('/fees/pay');

    await user.type(await screen.findByLabelText(/Which student paid/), 'aar');
    await waitFor(() =>
      expect(studentsGet).toHaveBeenCalledWith({
        query: { q: 'aar', status: 'active', limit: '8' },
      }),
    );
    await user.click(await screen.findByRole('button', { name: /Aarav Shah/ }));

    expect(await amountInput()).toBeInTheDocument();
    expect(router.state.location.search).toBe('?student=s1');
  });
});
