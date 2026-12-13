import type { ExamListItem } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ExamsPage from './ExamsPage';

const { getExams, getBatches } = vi.hoisted(() => ({ getExams: vi.fn(), getBatches: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { exams: { $get: getExams }, batches: { $get: getBatches } },
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const exam = (over: Partial<ExamListItem> & Pick<ExamListItem, 'id' | 'title'>): ExamListItem => ({
  heldOn: '2026-12-01',
  batchId: 'b1',
  batchName: 'Std 9 Maths',
  status: 'draft',
  subjectCount: 3,
  maxTotal: 150,
  markedCount: 0,
  completeCount: 0,
  studentCount: 20,
  ...over,
});

function renderPage(path = '/exams') {
  const router = createMemoryRouter(
    [
      { path: '/exams', element: <ExamsPage /> },
      { path: '/exams/new', element: <p>New exam page</p> },
      { path: '/exams/:id', element: <p>Exam page</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), router };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
  getExams.mockReset();
  getBatches.mockReset();
  getBatches.mockReturnValue(
    reply(200, {
      items: [
        { id: 'b1', name: 'Std 9 Maths', active: true },
        { id: 'b2', name: 'Std 10 Maths', active: true },
      ],
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ExamsPage', () => {
  it('groups exams by what to do next and links every card to its exam', async () => {
    getExams.mockReturnValue(
      reply(200, {
        items: [
          exam({ id: 'e1', title: 'Held, no marks' }),
          exam({ id: 'e2', title: 'Next week', heldOn: '2026-12-20' }),
          exam({ id: 'e3', title: 'Done', status: 'published', markedCount: 20 }),
        ],
      }),
    );
    renderPage();

    const headings = await screen.findAllByRole('heading', { level: 2 });
    expect(headings.map((h) => h.textContent)).toEqual(['Needs marks1', 'Upcoming1', 'Published1']);
    const held = screen.getByRole('link', { name: /Held, no marks/ });
    expect(held).toHaveAttribute('href', '/exams/e1');
    expect(within(held).getByText('Needs marks')).toBeInTheDocument();
    expect(within(held).getByText('0 of 20 complete')).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /Next week/ })).getByText('Upcoming'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('link', { name: /Done/ })).getByText('Published'),
    ).toBeInTheDocument();
  });

  it('keeps the batch filter in the address and asks the server for that batch', async () => {
    getExams.mockReturnValue(reply(200, { items: [exam({ id: 'e1', title: 'Unit Test 1' })] }));
    const { user, router } = renderPage();
    await screen.findByRole('link', { name: /Unit Test 1/ });

    await user.selectOptions(await screen.findByRole('combobox', { name: 'Batch' }), 'b2');

    await waitFor(() => expect(getExams).toHaveBeenCalledWith({ query: { batchId: 'b2' } }));
    expect(router.state.location.search).toBe('?batch=b2');
  });

  it('opens already filtered when the address carries a batch', async () => {
    getExams.mockReturnValue(reply(200, { items: [] }));
    renderPage('/exams?batch=b1');

    expect(await screen.findByText('No exams for this batch')).toBeInTheDocument();
    expect(getExams).toHaveBeenCalledWith({ query: { batchId: 'b1' } });
    expect(screen.getByRole('button', { name: 'Show all batches' })).toBeInTheDocument();
  });

  it('invites the first exam when there are none, with a way to create it', async () => {
    getExams.mockReturnValue(reply(200, { items: [] }));
    const { user, router } = renderPage();

    expect(await screen.findByText('No exams yet')).toBeInTheDocument();
    const [create] = screen.getAllByRole('link', { name: /New exam/ });
    await user.click(create as HTMLElement);

    expect(router.state.location.pathname).toBe('/exams/new');
  });

  it('offers a retry when the list cannot be loaded', async () => {
    getExams.mockReturnValue(reply(500, { error: { code: 'ERROR', message: 'Server is down' } }));
    renderPage();

    expect(await screen.findByText('Server is down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
