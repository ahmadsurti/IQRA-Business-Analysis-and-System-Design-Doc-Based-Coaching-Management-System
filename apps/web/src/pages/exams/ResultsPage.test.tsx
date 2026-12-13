import type { StudentResult } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ResultsPage from './ResultsPage';

const { getResults, family } = vi.hoisted(() => ({
  getResults: vi.fn(),
  family: { active: null as { id: string; name: string; batches: { name: string }[] } | null },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { students: { ':id': { results: { $get: getResults } } } },
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: { role: 'family' },
    institute: { name: 'IQRA Coaching', phone: '9876543210' },
  }),
  useActiveStudent: () => ({ active: family.active }),
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const result = (over: Partial<StudentResult> & Pick<StudentResult, 'exam'>): StudentResult => ({
  subjects: [
    { examSubjectId: 'm', name: 'Maths', maxMarks: 40, marks: 35, absent: false },
    { examSubjectId: 's', name: 'Science', maxMarks: 50, marks: null, absent: true },
  ],
  total: 35,
  maxTotal: 90,
  percent: 38.9,
  rank: 3,
  rankedOf: 24,
  classAverage: 52.5,
  highestTotal: 80,
  ...over,
});
const newest = result({
  exam: { id: 'e2', title: 'Mid-term', heldOn: '2026-12-10', batchName: 'Std 9 Maths' },
  total: 75,
  percent: 83.3,
  rank: 2,
  rankedOf: 12,
});
const older = result({
  exam: { id: 'e1', title: 'Unit Test 1', heldOn: '2026-10-27', batchName: 'Std 9 Maths' },
  percent: 78.3,
});

function renderPage() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <ResultsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  getResults.mockReset();
  family.active = { id: 's1', name: 'Aarav Shah', batches: [{ name: 'Std 9 Maths' }] };
});

describe('ResultsPage (family)', () => {
  it('shows the newest exam first with the percentage, the rank and an open breakdown', async () => {
    getResults.mockReturnValue(reply(200, { items: [newest, older] }));
    renderPage();

    const cards = await screen.findAllByRole('article');
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Mid-term result',
      'Unit Test 1 result',
    ]);
    const first = cards[0] as HTMLElement;
    expect(first).toHaveTextContent('83.3%');
    expect(first).toHaveTextContent('2 of 12');
    expect(first).toHaveTextContent('75 / 90');
    // The newest breakdown is open, the older one is folded away.
    expect(within(first).getByText('Maths')).toBeVisible();
    expect(within(cards[1] as HTMLElement).getByText('Maths')).not.toBeVisible();
    expect(getResults).toHaveBeenCalledWith({ param: { id: 's1' } });
  });

  it('says "Absent" and "Not entered" in words, never as a zero', async () => {
    getResults.mockReturnValue(
      reply(200, {
        items: [
          result({
            exam: { id: 'e2', title: 'Mid-term', heldOn: '2026-12-10', batchName: 'Std 9 Maths' },
            subjects: [
              { examSubjectId: 'm', name: 'Maths', maxMarks: 40, marks: 0, absent: false },
              { examSubjectId: 's', name: 'Science', maxMarks: 50, marks: null, absent: true },
              { examSubjectId: 'e', name: 'English', maxMarks: 50, marks: null, absent: false },
            ],
          }),
        ],
      }),
    );
    renderPage();

    const card = await screen.findByRole('article');
    expect(within(card).getByText('Absent')).toBeVisible();
    expect(within(card).getByText('Not entered')).toBeVisible();
    expect(within(card).getByText(/^0$/)).toBeVisible();
  });

  it('sums up the average and the direction in words, with a text alternative for the chart', async () => {
    getResults.mockReturnValue(reply(200, { items: [newest, older] }));
    renderPage();

    const summary = await screen.findByRole('region', { name: 'Overall performance' });
    expect(summary).toHaveTextContent('80.8%');
    expect(summary).toHaveTextContent('across 2 exams');
    expect(summary).toHaveTextContent('Up 5 points since the last exam');
    expect(within(summary).getByRole('img')).toHaveAccessibleName(
      'Percentage in each exam, oldest to newest: 78.3%, 83.3%',
    );
  });

  it('does not offer the class ranking, which is for the centre only', async () => {
    getResults.mockReturnValue(reply(200, { items: [newest] }));
    renderPage();

    await screen.findByRole('article');
    expect(screen.queryByRole('link', { name: /Class results/ })).not.toBeInTheDocument();
  });

  it('has a calm empty state and a way home when nothing is published', async () => {
    getResults.mockReturnValue(reply(200, { items: [] }));
    renderPage();

    expect(await screen.findByText('No results published yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to home/ })).toHaveAttribute('href', '/');
  });

  it('offers a retry when the results cannot be loaded', async () => {
    getResults.mockReturnValue(reply(500, { error: { code: 'ERROR', message: 'Server is down' } }));
    renderPage();

    expect(await screen.findByText('Server is down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('points to the office when the login is not linked to a student', () => {
    family.active = null;
    renderPage();

    expect(screen.getByText('No student linked yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call the office/ })).toHaveAttribute(
      'href',
      'tel:9876543210',
    );
    expect(getResults).not.toHaveBeenCalled();
  });
});
