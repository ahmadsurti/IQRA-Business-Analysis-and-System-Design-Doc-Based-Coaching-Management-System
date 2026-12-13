import type { FeeStatement, MeResponse, PaymentRecord } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import PaymentPage from './PaymentPage';

const { paymentGet, voidPost, statementGet, studentGet, session } = vi.hoisted(() => ({
  paymentGet: vi.fn(),
  voidPost: vi.fn(),
  statementGet: vi.fn(),
  studentGet: vi.fn(),
  session: { current: null as unknown as MeResponse },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    payments: { ':id': { $get: paymentGet, void: { $post: voidPost } } },
    students: { ':id': { $get: studentGet, fees: { $get: statementGet } } },
  },
}));
vi.mock('@/lib/auth', () => ({ useSession: () => session.current }));

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const fail = (status: number, code: string, message: string) => ({
  ok: false,
  status,
  json: async () => ({ error: { code, message } }),
});

const institute = {
  name: 'IQRA Coaching',
  tagline: null,
  phone: '9876543210',
  address: '12 Station Road',
  receiptPrefix: 'IQ',
  admissionPrefix: 'IQ',
  feeDueDay: 5,
  upiId: null,
};
const meAs = (role: 'owner' | 'family'): MeResponse => ({
  user: { id: 'u1', role, name: 'User', loginId: 'x', mustChangePassword: false },
  institute,
  students: [],
});

const payment: PaymentRecord = {
  id: 'p1',
  receiptNo: 'IQ-0042',
  studentId: 's1',
  studentName: 'Aarav Shah',
  admissionNo: 'IQ0007',
  amount: 225000,
  paidOn: '2026-12-13',
  mode: 'upi',
  reference: '4821',
  note: null,
  allocation: [
    { label: 'Oct 2026', amount: 150000 },
    { label: 'Nov 2026 (part)', amount: 75000 },
  ],
  createdAt: '2026-12-13T10:42:00.000Z',
  createdByName: 'Owner',
  voided: false,
  voidedAt: null,
  voidReason: null,
};
const statement = {
  student: { id: 's1', admissionNo: 'IQ0007', name: 'Aarav Shah', status: 'active', batches: [] },
  plan: null,
  summary: {
    totalCharged: 450000,
    dueToDate: 300000,
    paid: 225000,
    outstanding: 75000,
    advance: 0,
    paidThrough: '2026-10',
    overdueMonths: 1,
    oldestOverdueOn: '2026-11-05',
    nextDue: null,
  },
  lines: [],
  voidedCharges: [],
  payments: [],
  institute: { name: 'IQRA Coaching', phone: null, address: null, upiId: null },
} satisfies FeeStatement;

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/payments/:id', element: <PaymentPage /> },
      { path: '/fees', element: <p>Fees home</p> },
    ],
    { initialEntries: ['/payments/p1'] },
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
}

beforeEach(() => {
  vi.clearAllMocks();
  session.current = meAs('owner');
  paymentGet.mockResolvedValue(ok(payment));
  statementGet.mockResolvedValue(ok(statement));
  studentGet.mockResolvedValue(
    ok({
      primaryContact: 'father',
      fatherName: 'Imran Shah',
      fatherPhone: '9876500000',
      motherName: null,
      motherPhone: null,
      altPhone: null,
    }),
  );
});

describe('PaymentPage as the owner', () => {
  it('shows the receipt with what it covered and where the account stands', async () => {
    renderPage();
    const receipt = await screen.findByRole('article', { name: 'Receipt IQ-0042' });
    expect(
      within(receipt).getByText('Rupees Two Thousand Two Hundred Fifty Only'),
    ).toBeInTheDocument();
    expect(within(receipt).getByText('Paid in full')).toBeInTheDocument();
    expect(within(receipt).getByText('Part payment')).toBeInTheDocument();
    expect(await within(receipt).findByText(/Paid through/)).toHaveTextContent('Oct 2026');
    expect(within(receipt).getByText(/Balance due/)).toHaveTextContent('₹750');
  });

  it('offers a WhatsApp link to the guardian with the receipt in the message', async () => {
    renderPage();
    const share = await screen.findByRole('link', { name: /Share on WhatsApp/ });
    const href = share.getAttribute('href') ?? '';
    await waitFor(() => expect(decodeURIComponent(href)).toContain('IQ-0042'));
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: /Share on WhatsApp/ }).getAttribute('href'),
      ).toContain('wa.me/919876500000'),
    );
  });

  it('will not void without a reason, then voids and shows the VOID receipt', async () => {
    const voided = {
      ...payment,
      voided: true,
      voidedAt: '2026-12-14T05:00:00.000Z',
      voidReason: 'Entered twice',
    };
    // Like the real server: once voided, every later read returns the voided record.
    voidPost.mockImplementation(async () => {
      paymentGet.mockResolvedValue(ok(voided));
      return ok(voided);
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Void payment/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Void receipt IQ-0042?' });
    expect(within(dialog).getByText(/This cannot be undone/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Void payment' }));
    expect(await within(dialog).findByText('Give a short reason')).toBeInTheDocument();
    expect(voidPost).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText(/Reason/), 'Entered twice');
    await user.click(within(dialog).getByRole('button', { name: 'Void payment' }));

    await waitFor(() =>
      expect(voidPost).toHaveBeenCalledWith({
        param: { id: 'p1' },
        json: { reason: 'Entered twice' },
      }),
    );
    expect(await screen.findByText('This receipt was voided on 14 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Reason: Entered twice')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Void payment/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Record the correct payment/ })).toHaveAttribute(
      'href',
      '/fees/pay?student=s1',
    );
  });

  it('keeps the dialog open and shows the server message when voiding fails', async () => {
    voidPost.mockResolvedValue(fail(409, 'ALREADY_VOIDED', 'Receipt IQ-0042 is already voided'));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: /Void payment/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Reason/), 'Wrong student');
    await user.click(within(dialog).getByRole('button', { name: 'Void payment' }));
    expect(
      await within(dialog).findByText('Receipt IQ-0042 is already voided'),
    ).toBeInTheDocument();
  });
});

describe('PaymentPage as family', () => {
  beforeEach(() => {
    session.current = meAs('family');
  });

  it('can read and download the receipt but not share or void it', async () => {
    renderPage();
    await screen.findByRole('article', { name: 'Receipt IQ-0042' });
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Share on WhatsApp/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Void payment/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Record another payment/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to fees' })).toHaveAttribute('href', '/fees');
    expect(studentGet).not.toHaveBeenCalled();
  });

  it('shows a friendly page when the receipt is not theirs', async () => {
    paymentGet.mockResolvedValue(fail(404, 'NOT_FOUND', 'Payment not found'));
    renderPage();
    expect(await screen.findByText('Receipt not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to fees' })).toBeInTheDocument();
  });
});
