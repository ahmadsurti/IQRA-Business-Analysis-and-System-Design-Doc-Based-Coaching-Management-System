import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import StudentNewPage from './StudentNewPage';

const { post, batchesGet, yearsGet } = vi.hoisted(() => ({
  post: vi.fn(),
  batchesGet: vi.fn(),
  yearsGet: vi.fn(),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    students: { $post: post },
    batches: { $get: batchesGet },
    'academic-years': { $get: yearsGet },
  },
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: { id: 'u1', role: 'owner', name: 'Owner', loginId: 'owner', mustChangePassword: false },
    institute: { name: 'IQRA Coaching' },
    students: [],
  }),
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const batch = (id: string, name: string, monthlyFee: number, active = true) => ({
  id,
  academicYearId: 'y1',
  academicYearLabel: '2026-27',
  name,
  monthlyFee,
  active,
  studentCount: 12,
});

const created = {
  student: {
    id: 's1',
    admissionNo: 'IQ0042',
    name: 'Aarav Sharma',
    status: 'active',
    batches: [{ id: 'b1', name: 'Std 9' }],
    primaryContact: 'father',
    fatherName: null,
    fatherPhone: '9876543210',
    motherName: null,
    motherPhone: null,
    altPhone: null,
  },
  credentials: { loginId: 'IQ0042', tempPassword: 'k7m2q9xp' },
};

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/students/new', element: <StudentNewPage /> },
      { path: '/students', element: <p>Students list</p> },
    ],
    { initialEntries: ['/students/new'] },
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
  return { user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

async function chooseBatch(user: User, id: string) {
  await screen.findByRole('option', { name: /Std 9/ });
  await user.selectOptions(screen.getByLabelText(/^Batch/), id);
}

const feeBox = () => screen.getByLabelText('Monthly fee') as HTMLInputElement;

beforeEach(() => {
  post.mockReset();
  batchesGet.mockReset();
  yearsGet.mockReset();
  batchesGet.mockReturnValue(
    reply(200, {
      items: [
        batch('b1', 'Std 9', 150000),
        batch('b2', 'Std 10', 200000),
        batch('b3', 'Old', 90000, false),
      ],
    }),
  );
  yearsGet.mockReturnValue(
    reply(200, {
      items: [
        {
          id: 'y1',
          label: '2026-27',
          startsOn: '2026-04-01',
          endsOn: '2027-03-31',
          isCurrent: true,
        },
      ],
    }),
  );
  post.mockReturnValue(reply(201, created));
});

describe('StudentNewPage', () => {
  it('offers only open batches and pre-fills the monthly fee from the chosen one', async () => {
    const { user } = renderPage();
    await chooseBatch(user, 'b1');
    expect(screen.queryByRole('option', { name: /Old/ })).not.toBeInTheDocument();
    expect(feeBox().value).toBe('1500');

    await user.selectOptions(screen.getByLabelText(/^Batch/), 'b2');
    expect(feeBox().value).toBe('2000');
  });

  it('keeps a fee the owner typed for this student when the batch changes', async () => {
    const { user } = renderPage();
    await chooseBatch(user, 'b1');
    await user.clear(feeBox());
    await user.type(feeBox(), '1200');
    await user.selectOptions(screen.getByLabelText(/^Batch/), 'b2');
    expect(feeBox().value).toBe('1200');
  });

  it('shows what the fee plan will charge, from the joining month to the end of the year', async () => {
    const { user } = renderPage();
    await chooseBatch(user, 'b1');
    fireEvent.change(screen.getByLabelText('Joining date'), { target: { value: '2026-10-05' } });
    expect(
      await screen.findByText(/6 monthly charges up to Mar 2027, ₹9,000 in total/),
    ).toBeInTheDocument();
    expect(screen.getByText('Oct 2026')).toBeInTheDocument();
  });

  it('submits the student with normalised phone, fee in paise and the chosen batch, then shows the login once', async () => {
    const { user } = renderPage();
    await user.type(screen.getByLabelText(/^Full name/), 'Aarav Sharma');
    await user.type(screen.getByLabelText("Father's phone"), '+91 98765 43210');
    await chooseBatch(user, 'b1');
    await user.clear(feeBox());
    await user.type(feeBox(), '1200');
    fireEvent.change(screen.getByLabelText('Joining date'), { target: { value: '2026-10-05' } });
    await user.click(screen.getByRole('button', { name: 'Add student' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0]?.[0].json).toMatchObject({
      name: 'Aarav Sharma',
      fatherPhone: '9876543210',
      motherPhone: null,
      gender: null,
      primaryContact: 'father',
      batchId: 'b1',
      monthlyFee: 120000,
      joinedOn: '2026-10-05',
    });

    const sheet = await screen.findByRole('dialog', { name: 'Login created' });
    expect(within(sheet).getByText('IQ0042')).toBeInTheDocument();
    expect(within(sheet).getByText('k7m2q9xp')).toBeInTheDocument();
    expect(within(sheet).getByText(/shown only now/i)).toBeInTheDocument();
    // No toast: it would cover the Copy and WhatsApp buttons in the sheet.
    expect(screen.queryByText('Aarav Sharma admitted as IQ0042.')).not.toBeInTheDocument();
  });

  it('after the sheet closes offers Add another and Open profile, and forgets the password', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user } = renderPage();
    await user.type(screen.getByLabelText(/^Full name/), 'Aarav Sharma');
    await user.type(screen.getByLabelText("Father's phone"), '9876543210');
    await chooseBatch(user, 'b1');
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    await user.click(await screen.findByRole('button', { name: 'Done' }));

    expect(confirm).toHaveBeenCalled(); // closed without copying
    expect(screen.queryByText('k7m2q9xp')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open profile/ })).toHaveAttribute(
      'href',
      '/students/s1',
    );

    await user.click(screen.getByRole('button', { name: /Add another/ }));
    expect((screen.getByLabelText(/^Full name/) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'Add student' })).toBeInTheDocument();
    confirm.mockRestore();
  });

  it('asks for the missing essentials instead of posting', async () => {
    const { user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Add student' }));
    expect(await screen.findByText('Enter the student name')).toBeInTheDocument();
    expect(screen.getByText('Choose a batch')).toBeInTheDocument();
    expect(screen.getByText('Add at least one parent phone number')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('keeps the form and shows the server message beside the field when it refuses', async () => {
    post.mockReturnValue(
      reply(422, {
        error: {
          code: 'VALIDATION',
          message: 'Check the form',
          fields: { batchId: 'Std 9 is not taking new students' },
        },
      }),
    );
    const { user } = renderPage();
    await user.type(screen.getByLabelText(/^Full name/), 'Aarav Sharma');
    await user.type(screen.getByLabelText("Father's phone"), '9876543210');
    await chooseBatch(user, 'b1');
    await user.click(screen.getByRole('button', { name: 'Add student' }));

    expect(await screen.findByText('Std 9 is not taking new students')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect((screen.getByLabelText(/^Full name/) as HTMLInputElement).value).toBe('Aarav Sharma');
  });

  it('points to Settings when there is no open batch to put the student in', async () => {
    batchesGet.mockReturnValue(reply(200, { items: [batch('b3', 'Old', 90000, false)] }));
    renderPage();
    expect(await screen.findByText(/no open batches yet/i)).toBeInTheDocument();
  });
});
