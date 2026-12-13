import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentsPage from './StudentsPage';

const { studentsGet, batchesGet, session } = vi.hoisted(() => ({
  studentsGet: vi.fn(),
  batchesGet: vi.fn(),
  session: { role: 'owner' as 'owner' | 'staff' },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { students: { $get: studentsGet }, batches: { $get: batchesGet } },
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: { id: 'u1', role: session.role, name: 'Me', loginId: 'me', mustChangePassword: false },
    institute: { name: 'IQRA Coaching' },
    students: [],
  }),
}));

const reply = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

const student = (n: number, outstanding?: number) => ({
  id: `s${n}`,
  admissionNo: `IQ000${n}`,
  name: `Student ${n}`,
  status: 'active',
  batches: [{ id: 'b1', name: 'Std 9' }],
  fatherName: null,
  fatherPhone: '9876543210',
  motherName: null,
  motherPhone: null,
  contactPhone: '9876543210',
  ...(outstanding === undefined ? {} : { outstanding }),
});

function renderPage(url = '/students') {
  const router = createMemoryRouter(
    [
      { path: '/students', element: <StudentsPage /> },
      { path: '/students/:id', element: <p>Profile</p> },
    ],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}

const lastQuery = () => studentsGet.mock.calls.at(-1)?.[0].query;

beforeEach(() => {
  session.role = 'owner';
  studentsGet.mockReset();
  batchesGet.mockReset();
  batchesGet.mockReturnValue(
    reply({
      items: [
        {
          id: 'b1',
          academicYearId: 'y1',
          academicYearLabel: '2026-27',
          name: 'Std 9',
          monthlyFee: 150000,
          active: true,
          studentCount: 2,
        },
      ],
    }),
  );
  studentsGet.mockReturnValue(
    reply({ items: [student(1, 250000), student(2, 0)], total: 2, limit: 50, offset: 0 }),
  );
});

describe('StudentsPage', () => {
  it('lets the owner see who owes money and add or import students', async () => {
    renderPage();
    expect(await screen.findByText('Student 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Student 1.*₹2,500 due/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Student 2/ })).not.toHaveAccessibleName(/due/);
    expect(screen.getByRole('link', { name: /Add student/ })).toHaveAttribute(
      'href',
      '/students/new',
    );
    expect(screen.getByRole('link', { name: /Import CSV/ })).toHaveAttribute(
      'href',
      '/students/import',
    );
    expect(screen.getByText('2 students')).toBeInTheDocument();
  });

  it('shows staff the list without any money and without add or import', async () => {
    session.role = 'staff';
    studentsGet.mockReturnValue(
      reply({ items: [student(1), student(2)], total: 2, limit: 50, offset: 0 }),
    );
    renderPage();
    expect(await screen.findByText('Student 1')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Add student/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Import CSV/ })).not.toBeInTheDocument();
  });

  it('searches the server once typing pauses, and keeps the search in the URL', async () => {
    const { router, user } = renderPage();
    await screen.findByText('Student 1');
    await user.type(screen.getByLabelText('Search students'), 'asha');
    expect(studentsGet.mock.calls.filter((c) => c[0].query.q === 'asha')).toHaveLength(0);
    await waitFor(() => expect(lastQuery()).toMatchObject({ q: 'asha', status: 'active' }));
    expect(router.state.location.search).toBe('?q=asha');
  });

  it('applies the batch and status filters from the address', async () => {
    renderPage('/students?batch=b1&status=inactive');
    await screen.findByText('Student 1');
    expect(lastQuery()).toMatchObject({ batchId: 'b1', status: 'inactive' });
  });

  it('asks the server for every status when All is chosen', async () => {
    const { user } = renderPage();
    await screen.findByText('Student 1');
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ status: '' }));
  });

  it('says nothing matches and offers to clear the filters', async () => {
    studentsGet.mockReturnValue(reply({ items: [], total: 0, limit: 50, offset: 0 }));
    const { router, user } = renderPage('/students?status=inactive');
    expect(await screen.findByText('No students match')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('invites the owner to add the first student when there are none at all', async () => {
    studentsGet.mockReturnValue(reply({ items: [], total: 0, limit: 50, offset: 0 }));
    renderPage();
    expect(await screen.findByText('No students yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Add student/ }).length).toBeGreaterThan(0);
  });

  it('loads the next page and appends it', async () => {
    studentsGet
      .mockReturnValueOnce(
        reply({ items: [student(1), student(2)], total: 3, limit: 2, offset: 0 }),
      )
      .mockReturnValueOnce(reply({ items: [student(3)], total: 3, limit: 2, offset: 2 }));
    const { user } = renderPage();
    expect(await screen.findByText('Showing 2 of 3 students')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Student 3')).toBeInTheDocument();
    expect(lastQuery()).toMatchObject({ offset: '2' });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('shows a retry when the list cannot be loaded', async () => {
    studentsGet.mockReturnValue(
      Promise.resolve({
        ok: false,
        status: 500,
        json: async () => ({ error: { code: 'INTERNAL', message: 'Something went wrong' } }),
      }),
    );
    renderPage();
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });
});
