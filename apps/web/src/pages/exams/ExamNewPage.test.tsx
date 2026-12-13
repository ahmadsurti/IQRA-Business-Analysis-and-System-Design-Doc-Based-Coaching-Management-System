import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import ExamNewPage from './ExamNewPage';

const { getBatches, postExam, session } = vi.hoisted(() => ({
  getBatches: vi.fn(),
  postExam: vi.fn(),
  session: { role: 'staff' as 'owner' | 'staff' },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { batches: { $get: getBatches }, exams: { $post: postExam } },
}));
vi.mock('@/lib/auth', () => ({ useSession: () => ({ user: { role: session.role } }) }));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const batch = (id: string, name: string, active = true) => ({ id, name, active });

function OpenedExam() {
  return <p>Marks page for exam {useParams().id}</p>;
}

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/exams/new', element: <ExamNewPage /> },
      { path: '/exams/:id', element: <OpenedExam /> },
      { path: '/exams', element: <p>Exams list page</p> },
    ],
    { initialEntries: ['/exams/new'] },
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
  return { user: userEvent.setup(), router };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
  getBatches.mockReset();
  postExam.mockReset();
  session.role = 'staff';
  getBatches.mockReturnValue(
    reply(200, {
      items: [batch('b1', 'Std 9 Maths'), batch('b2', 'Std 10 Maths'), batch('b3', 'Old', false)],
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ExamNewPage', () => {
  it('names what is missing instead of submitting an empty exam', async () => {
    const { user } = renderPage();
    await screen.findByRole('button', { name: 'Create exam' });

    await user.click(screen.getByRole('button', { name: 'Create exam' }));

    // "Choose a batch" is also the select's placeholder option, so look at the error messages only.
    const errors = await screen.findAllByRole('alert');
    expect(errors.map((e) => e.textContent)).toEqual([
      'Choose a batch',
      'Enter an exam title',
      'Enter the subject name',
    ]);
    expect(postExam).not.toHaveBeenCalled();
  });

  it('offers active batches only and defaults the date to today', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Create exam' });

    expect(screen.getByRole('option', { name: 'Std 10 Maths' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Old' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Exam date/)).toHaveValue('2026-12-13');
  });

  it('creates the exam from quick-add subjects and lands on its marks with a toast', async () => {
    postExam.mockReturnValue(
      reply(201, { exam: { id: 'e9', title: 'Unit Test 1' }, subjects: [], students: [] }),
    );
    const { user, router } = renderPage();
    await screen.findByRole('button', { name: 'Create exam' });

    await user.selectOptions(screen.getByLabelText(/Batch/), 'b1');
    await user.type(screen.getByLabelText(/Exam name/), 'Unit Test 1');
    // The empty first row takes the first chip; the next chip adds a row that copies the maximum.
    await user.click(screen.getByRole('button', { name: 'Maths' }));
    await user.click(screen.getByRole('button', { name: 'Science' }));
    const first = screen.getByLabelText('Subject 1 maximum marks');
    await user.clear(first);
    await user.type(first, '20');
    await user.click(screen.getByRole('button', { name: 'Create exam' }));

    await waitFor(() => expect(postExam).toHaveBeenCalledTimes(1));
    expect(postExam).toHaveBeenCalledWith({
      json: {
        batchId: 'b1',
        title: 'Unit Test 1',
        heldOn: '2026-12-13',
        subjects: [
          { name: 'Maths', maxMarks: 20 },
          { name: 'Science', maxMarks: 100 },
        ],
      },
    });
    expect(await screen.findByText('Marks page for exam e9')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/exams/e9');
    expect(
      screen.getByText('Unit Test 1 is set up. Enter the marks as they come in.'),
    ).toBeInTheDocument();
  });

  it('shows the server message under the field it belongs to', async () => {
    postExam.mockReturnValue(
      reply(422, {
        error: {
          code: 'VALIDATION',
          message: 'Invalid',
          fields: { 'subjects.1.name': '"Maths" is listed twice' },
        },
      }),
    );
    const { user } = renderPage();
    await screen.findByRole('button', { name: 'Create exam' });
    await user.selectOptions(screen.getByLabelText(/Batch/), 'b1');
    await user.type(screen.getByLabelText(/Exam name/), 'Unit Test 1');
    await user.click(screen.getByRole('button', { name: 'Maths' }));
    await user.click(screen.getByRole('button', { name: 'Add another subject' }));
    await user.type(screen.getByLabelText('Subject 2 name'), 'maths');

    await user.click(screen.getByRole('button', { name: 'Create exam' }));

    expect(await screen.findByText('"Maths" is listed twice')).toBeInTheDocument();
  });

  it('sends the owner to add a batch when there is none', async () => {
    getBatches.mockReturnValue(reply(200, { items: [] }));
    session.role = 'owner';
    renderPage();

    expect(await screen.findByRole('link', { name: 'Add a batch' })).toHaveAttribute(
      'href',
      '/settings/batches',
    );
  });

  it('tells staff to ask the owner when there is no batch, and leads back to the exams', async () => {
    getBatches.mockReturnValue(reply(200, { items: [] }));
    renderPage();

    expect(await screen.findByText(/Ask the owner to add one/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to exams' })).toHaveAttribute('href', '/exams');
    expect(screen.queryByRole('link', { name: 'Add a batch' })).not.toBeInTheDocument();
  });

  it('asks before leaving a half-filled form', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user, router } = renderPage();
    await screen.findByRole('button', { name: 'Create exam' });
    await user.type(screen.getByLabelText(/Exam name/), 'Unit');

    await user.click(screen.getByRole('link', { name: 'Cancel' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(router.state.location.pathname).toBe('/exams/new');
  });
});
