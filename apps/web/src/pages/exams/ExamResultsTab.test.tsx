import type { ExamResults, ResultRow } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExamResultsTab } from './ExamResultsTab';

const { getResults } = vi.hoisted(() => ({ getResults: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { exams: { ':id': { results: { $get: getResults } } } },
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const subjects = [
  { id: 'maths', name: 'Maths', maxMarks: 40 },
  { id: 'sci', name: 'Science', maxMarks: 50 },
];
const row = (
  id: string,
  name: string,
  rank: number | null,
  maths: { marks: number | null; absent?: boolean },
  sci: { marks: number | null; absent?: boolean },
): ResultRow => {
  const total = (maths.marks ?? 0) + (sci.marks ?? 0);
  return {
    rank,
    studentId: id,
    admissionNo: `IQ-${id}`,
    name,
    total,
    percent: rank === null ? null : Math.round((total / 90) * 1000) / 10,
    perSubject: [
      { examSubjectId: 'maths', marks: maths.marks, absent: maths.absent ?? false, maxMarks: 40 },
      { examSubjectId: 'sci', marks: sci.marks, absent: sci.absent ?? false, maxMarks: 50 },
    ],
  };
};

/** Two students tied on 80 share rank 2, so the next rank is 4. Neel was absent throughout. */
const ranked = (status: 'draft' | 'published' = 'published'): ExamResults => ({
  exam: {
    id: 'e1',
    title: 'Unit Test 1',
    heldOn: '2026-12-10',
    batchId: 'b1',
    batchName: 'Std 9 Maths',
    status,
    subjectCount: 2,
    maxTotal: 90,
    markedCount: 5,
    completeCount: 5,
    studentCount: 5,
  },
  subjects,
  rows: [
    row('a', 'Aarav Shah', 1, { marks: 40 }, { marks: 45 }),
    row('b', 'Diya Patel', 2, { marks: 35 }, { marks: 45 }),
    row('c', 'Kabir Khan', 2, { marks: 30 }, { marks: 50 }),
    row('d', 'Meera Joshi', 4, { marks: 32.5 }, { marks: 37.5 }),
    row('e', 'Neel Rao', null, { marks: null, absent: true }, { marks: null, absent: true }),
  ],
  stats: { count: 4, average: 78.75, highest: 85, maxTotal: 90 },
});

function renderTab(onEnterMarks = vi.fn()) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ExamResultsTab examId="e1" onEnterMarks={onEnterMarks} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), onEnterMarks };
}

const rankingItems = async () =>
  within(await screen.findByRole('list', { name: 'Ranking for Unit Test 1' })).getAllByRole(
    'listitem',
  );

beforeEach(() => getResults.mockReset());

describe('ExamResultsTab', () => {
  it('shows tied students on the same rank and skips the next one: 1, 2, 2, 4', async () => {
    getResults.mockReturnValue(reply(200, ranked()));
    renderTab();

    const items = await rankingItems();

    // The word "Rank" is visually hidden; its parent holds the whole spoken label.
    expect(items.map((li) => within(li).getByText(/^Rank/).parentElement?.textContent)).toEqual([
      'Rank 1',
      'Rank 2',
      'Rank 2',
      'Rank 4',
      'Rank —',
    ]);
    // Only the two sharing a rank are flagged, so nobody wonders where rank 3 went.
    expect(screen.getAllByText('Tied')).toHaveLength(2);
    expect(within(items[1] as HTMLElement).getByText('Tied')).toBeInTheDocument();
    expect(within(items[2] as HTMLElement).getByText('Tied')).toBeInTheDocument();
  });

  it('keeps empty, absent and a real mark apart, with each mark out of its maximum', async () => {
    getResults.mockReturnValue(reply(200, ranked()));
    renderTab();

    const items = await rankingItems();

    expect(within(items[3] as HTMLElement).getByText('32.5')).toBeInTheDocument();
    expect(within(items[3] as HTMLElement).getByText('70')).toBeInTheDocument();
    expect(within(items[0] as HTMLElement).getByText('85')).toBeInTheDocument();
    // Neel: no total, no percentage, "Absent" in the total and in both subjects.
    expect(within(items[4] as HTMLElement).getAllByText('Absent')).toHaveLength(3);
  });

  it('links every student to their results and states the class average and top score', async () => {
    getResults.mockReturnValue(reply(200, ranked()));
    renderTab();

    await rankingItems();

    expect(screen.getByRole('link', { name: 'Aarav Shah' })).toHaveAttribute(
      'href',
      '/students/a?tab=results',
    );
    expect(screen.getByRole('link', { name: 'Neel Rao' })).toHaveAttribute(
      'href',
      '/students/e?tab=results',
    );
    const average = screen.getByText('Class average').closest('.card') as HTMLElement;
    expect(average).toHaveTextContent('78.75');
    expect(average).toHaveTextContent('out of 90');
    const top = screen.getByText('Top score').closest('.card') as HTMLElement;
    expect(top).toHaveTextContent('85');
    expect(top).toHaveTextContent('Aarav Shah');
    expect(screen.getByText('Ranked').closest('.card')).toHaveTextContent('1 with no marks');
  });

  it('flags a draft as a preview and points back to the marks', async () => {
    getResults.mockReturnValue(reply(200, ranked('draft')));
    const { user, onEnterMarks } = renderTab();

    expect(await screen.findByText(/Preview only/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to marks' }));

    expect(onEnterMarks).toHaveBeenCalledTimes(1);
  });

  it('does not call a published exam a preview', async () => {
    getResults.mockReturnValue(reply(200, ranked('published')));
    renderTab();

    await rankingItems();

    expect(screen.queryByText(/Preview only/)).not.toBeInTheDocument();
  });

  it('offers a way on when nobody can be ranked yet', async () => {
    getResults.mockReturnValue(
      reply(200, {
        ...ranked('draft'),
        rows: [row('e', 'Neel Rao', null, { marks: null }, { marks: null })],
        stats: { count: 0, average: null, highest: null, maxTotal: 90 },
      }),
    );
    const { user, onEnterMarks } = renderTab();

    expect(await screen.findByText('No results to rank yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Enter marks/ }));

    expect(onEnterMarks).toHaveBeenCalledTimes(1);
  });

  it('says what went wrong and offers a retry when the results cannot be loaded', async () => {
    getResults.mockReturnValue(reply(500, { error: { code: 'ERROR', message: 'Server is down' } }));
    renderTab();

    expect(await screen.findByText('Server is down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
