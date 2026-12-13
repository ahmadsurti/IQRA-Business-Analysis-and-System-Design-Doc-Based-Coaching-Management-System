import type { ExamDetail, ExamResults } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import ExamDetailPage from './ExamDetailPage';

const { getDetail, putMarks, publish, getResults } = vi.hoisted(() => ({
  getDetail: vi.fn(),
  putMarks: vi.fn(),
  publish: vi.fn(),
  getResults: vi.fn(),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    exams: {
      ':id': {
        $get: getDetail,
        marks: { $put: putMarks },
        publish: { $post: publish },
        results: { $get: getResults },
      },
    },
  },
}));
vi.mock('@/lib/auth', () => ({ useSession: () => ({ user: { role: 'staff' } }) }));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const subjects = [
  { id: 'maths', name: 'Maths', maxMarks: 40 },
  { id: 'sci', name: 'Science', maxMarks: 50 },
];
const detail = (
  over: { status?: 'draft' | 'published'; markedCount?: number } = {},
): ExamDetail => ({
  exam: {
    id: 'e1',
    title: 'Unit Test 1',
    heldOn: '2026-12-10',
    batchId: 'b1',
    batchName: 'Std 9 Maths',
    status: over.status ?? 'draft',
    subjectCount: 2,
    maxTotal: 90,
    markedCount: over.markedCount ?? 0,
    completeCount: 0,
    studentCount: 3,
  },
  subjects,
  students: [
    { studentId: 'a', admissionNo: 'IQ0001', name: 'Aarav Shah', marks: {} },
    { studentId: 'b', admissionNo: 'IQ0002', name: 'Diya Patel', marks: {} },
    { studentId: 'c', admissionNo: 'IQ0003', name: 'Kabir Khan', marks: {} },
  ],
});
/** What the server returns after the save in the first test. */
const savedDetail = (): ExamDetail => {
  const base = detail({ markedCount: 2 });
  const [a, b, c] = base.students;
  return {
    ...base,
    students: [
      {
        ...a!,
        marks: { maths: { marks: 30, absent: false }, sci: { marks: 45, absent: false } },
      },
      { ...b!, marks: { maths: { marks: 0, absent: false }, sci: { marks: null, absent: true } } },
      c!,
    ],
  };
};
const results = (status: 'draft' | 'published'): ExamResults => ({
  exam: detail({ status, markedCount: 2 }).exam,
  subjects,
  rows: [
    {
      rank: 1,
      studentId: 'a',
      admissionNo: 'IQ0001',
      name: 'Aarav Shah',
      total: 75,
      percent: 83.3,
      perSubject: [
        { examSubjectId: 'maths', marks: 30, absent: false, maxMarks: 40 },
        { examSubjectId: 'sci', marks: 45, absent: false, maxMarks: 50 },
      ],
    },
  ],
  stats: { count: 1, average: 75, highest: 75, maxTotal: 90 },
});

function renderPage(path = '/exams/e1') {
  const router = createMemoryRouter(
    [
      { path: '/exams/:id', element: <ExamDetailPage /> },
      { path: '/exams', element: <p>Exams list page</p> },
    ],
    { initialEntries: [path] },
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

const marksBox = (subject: string, student: string, out: number) =>
  screen.getByRole('textbox', { name: `${subject} marks for ${student}, out of ${out}` });
const absentBox = (subject: string, student: string) =>
  screen.getByRole('checkbox', { name: `${subject} absent for ${student}` });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
  for (const fn of [getDetail, putMarks, publish, getResults]) fn.mockReset();
  getDetail.mockReturnValue(reply(200, detail()));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ExamDetailPage: entering marks', () => {
  it('opens on the marks grid with nothing to save and the progress counter at zero', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Unit Test 1' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Marks' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Save marks' })).toBeDisabled();
    expect(screen.getByText(/of 3 students done/)).toHaveTextContent('0 of 3 students done');
  });

  it('saves only the boxes that were typed, keeping 0, a mark and Absent apart', async () => {
    putMarks.mockReturnValue(reply(200, savedDetail()));
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Unit Test 1' });

    await user.type(marksBox('Maths', 'Aarav Shah', 40), '30');
    await user.type(marksBox('Science', 'Aarav Shah', 50), '45');
    await user.type(marksBox('Maths', 'Diya Patel', 40), '0');
    await user.click(absentBox('Science', 'Diya Patel'));

    expect(marksBox('Science', 'Diya Patel', 50)).toBeDisabled();
    expect(screen.getByText(/of 3 students done/)).toHaveTextContent('2 of 3 students done');
    expect(screen.getByText('4 changes not saved yet')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save marks' }));

    await waitFor(() => expect(putMarks).toHaveBeenCalledTimes(1));
    expect(putMarks).toHaveBeenCalledWith({
      param: { id: 'e1' },
      json: {
        entries: [
          { examSubjectId: 'maths', studentId: 'a', marks: 30, absent: false },
          { examSubjectId: 'sci', studentId: 'a', marks: 45, absent: false },
          { examSubjectId: 'maths', studentId: 'b', marks: 0, absent: false },
          { examSubjectId: 'sci', studentId: 'b', marks: null, absent: true },
        ],
      },
    });
    expect(await screen.findByText('Marks saved for 2 students.')).toBeInTheDocument();
    // Saved: the button is now the way on to the results.
    expect(screen.getByRole('button', { name: 'View results' })).toBeInTheDocument();
  });

  it('shows an over-maximum mark in words and refuses to save it', async () => {
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Unit Test 1' });
    const box = marksBox('Maths', 'Aarav Shah', 40);

    await user.type(box, '41');

    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Maximum is 40');
    expect(screen.getByText('1 box to fix before saving')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save marks' })).toBeDisabled();
    expect(putMarks).not.toHaveBeenCalled();
  });

  it('keeps the typed marks when the server refuses the save, and says why', async () => {
    putMarks.mockReturnValue(
      reply(422, {
        error: {
          code: 'VALIDATION',
          message: 'Aarav Shah / Maths: marks must be between 0 and 40',
        },
      }),
    );
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Unit Test 1' });
    await user.type(marksBox('Maths', 'Aarav Shah', 40), '30');

    await user.click(screen.getByRole('button', { name: 'Save marks' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('marks must be between 0 and 40');
    expect(marksBox('Maths', 'Aarav Shah', 40)).toHaveValue('30');
    expect(screen.getByRole('button', { name: 'Save marks' })).toBeEnabled();
  });

  it('asks before leaving the tab with unsaved marks, and keeps them if you stay', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Unit Test 1' });
    await user.type(marksBox('Maths', 'Aarav Shah', 40), '30');

    await user.click(screen.getByRole('tab', { name: 'Results' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(screen.getByRole('tab', { name: 'Marks' })).toHaveAttribute('aria-selected', 'true');
    expect(marksBox('Maths', 'Aarav Shah', 40)).toHaveValue('30');
  });
});

describe('ExamDetailPage: publishing', () => {
  it('explains why publishing is not possible yet, then why saving must come first', async () => {
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Unit Test 1' });
    const publishButton = screen.getByRole('button', { name: /Publish results/ });

    expect(publishButton).toBeDisabled();
    expect(screen.getByText('Enter marks for at least one student first.')).toBeInTheDocument();

    await user.type(marksBox('Maths', 'Aarav Shah', 40), '30');
    expect(screen.getByText(/Save your marks first/)).toBeInTheDocument();
    expect(publishButton).toBeDisabled();
  });

  it('tells you who will be notified, publishes on confirm and moves to the results', async () => {
    getDetail.mockReturnValue(reply(200, savedDetail()));
    publish.mockReturnValue(reply(200, detail({ status: 'published', markedCount: 2 })));
    getResults.mockReturnValue(reply(200, results('published')));
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Unit Test 1' });

    await user.click(screen.getByRole('button', { name: /Publish results/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish these results?' });
    expect(dialog).toHaveTextContent('3 students in Std 9 Maths get a notification');
    expect(dialog).toHaveTextContent('1 student with no marks');
    await user.click(within(dialog).getByRole('button', { name: 'Publish and notify' }));

    await waitFor(() => expect(publish).toHaveBeenCalledWith({ param: { id: 'e1' } }));
    expect(
      await screen.findByText('Results published. Families have been notified.'),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('list', { name: 'Ranking for Unit Test 1' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Results' })).toHaveAttribute('aria-selected', 'true');
  });

  it('opens a published exam on its results, and tells the person a correction notifies families', async () => {
    getDetail.mockReturnValue(reply(200, detail({ status: 'published', markedCount: 2 })));
    getResults.mockReturnValue(reply(200, results('published')));
    const { user } = renderPage();

    expect(
      await screen.findByRole('list', { name: 'Ranking for Unit Test 1' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Preview only/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Marks' }));
    await user.type(marksBox('Maths', 'Aarav Shah', 40), '31');
    expect(screen.getByText('1 change not saved yet · 1 family will be told')).toBeInTheDocument();
  });
});
