import type { StudentAttendance } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudentAttendancePanel } from './StudentAttendancePanel';

const { getMonth, getYears } = vi.hoisted(() => ({ getMonth: vi.fn(), getYears: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    students: { ':id': { attendance: { $get: getMonth } } },
    'academic-years': { $get: getYears },
  },
}));

const reply = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

const december: StudentAttendance = {
  month: '2026-12',
  days: [
    { date: '2026-12-01', status: 'P', batchName: 'Std 9 Maths', title: null },
    { date: '2026-12-02', status: 'A', batchName: 'Std 9 Maths', title: null },
    { date: '2026-12-03', status: 'L', batchName: 'Std 9 Maths', title: null },
    { date: '2026-12-07', status: 'A', batchName: 'Std 9 Maths', title: 'Revision' },
  ],
  totals: { P: 1, A: 2, L: 1, E: 0, total: 4, percent: 50 },
};
const quiet = (month: string): StudentAttendance => ({
  month,
  days: [],
  totals: { P: 0, A: 0, L: 0, E: 0, total: 0, percent: null },
});

function renderPanel() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <StudentAttendancePanel studentId="s1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
  getMonth.mockReset();
  getYears.mockReset();
  getMonth.mockImplementation(({ query }: { query: { month: string } }) =>
    reply(query.month === '2026-12' ? december : quiet(query.month)),
  );
  getYears.mockReturnValue(
    reply({
      items: [
        {
          id: 'y2',
          label: '2026-27',
          startsOn: '2026-04-01',
          endsOn: '2027-03-31',
          isCurrent: true,
        },
        {
          id: 'y1',
          label: '2025-26',
          startsOn: '2025-04-01',
          endsOn: '2026-03-31',
          isCurrent: false,
        },
      ],
    }),
  );
});
afterEach(() => vi.useRealTimers());

describe('StudentAttendancePanel', () => {
  it('shows the month: percentage, counts, calendar days and absent days', async () => {
    renderPanel();
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Dec 2026' })).toBeInTheDocument();
    expect(screen.getByText('2 of 4 classes attended')).toBeInTheDocument();
    expect(screen.getByText(/Late counts as attended/)).toBeInTheDocument();
    expect(getMonth).toHaveBeenCalledWith({ param: { id: 's1' }, query: { month: '2026-12' } });

    // One cell per day, each readable without colour.
    const table = screen.getByRole('table', { name: 'Attendance for Dec 2026' });
    expect(within(table).getByText('Tue, 1 Dec 2026: Present')).toBeInTheDocument();
    expect(within(table).getByText('Wed, 2 Dec 2026: Absent')).toBeInTheDocument();
    expect(within(table).getByText('Thu, 3 Dec 2026: Late')).toBeInTheDocument();
    expect(within(table).getByText('Fri, 4 Dec 2026: No class')).toBeInTheDocument();
    expect(within(table).getByText('Sun, 13 Dec 2026: No class (today)')).toBeInTheDocument();
    expect(within(table).getByText('Mon, 14 Dec 2026: Upcoming')).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

    // Absent days, newest first, with the session title.
    const list = screen
      .getByRole('heading', { name: 'Absent days' })
      .closest('section') as HTMLElement;
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringContaining('Mon, 7 Dec 2026'),
      expect.stringContaining('Wed, 2 Dec 2026'),
    ]);
    expect(within(list).getByText('Std 9 Maths · Revision')).toBeInTheDocument();
  });

  it('cannot go past this month, or before the academic year began', async () => {
    const user = renderPanel();
    await screen.findByText('50%');
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    const prev = screen.getByRole('button', { name: 'Previous month' });
    await waitFor(() => expect(prev).toBeEnabled());

    for (let i = 0; i < 8; i++) await user.click(prev); // Dec back to Apr
    expect(await screen.findByRole('heading', { name: 'Apr 2026' })).toBeInTheDocument();
    expect(getMonth).toHaveBeenLastCalledWith({ param: { id: 's1' }, query: { month: '2026-04' } });
    expect(prev).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled();

    // A month with no classes says so instead of showing zeros.
    expect(await screen.findByText('No classes recorded yet')).toBeInTheDocument();
    expect(screen.getByText('No absences recorded in Apr 2026.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to this month' }));
    expect(await screen.findByRole('heading', { name: 'Dec 2026' })).toBeInTheDocument();
  });

  it('shows an error with a retry when the month cannot be loaded', async () => {
    getMonth.mockReturnValue(
      Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({ error: { code: 'NOT_FOUND', message: 'Student not found' } }),
      }),
    );
    renderPanel();
    expect(await screen.findByText('Student not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
