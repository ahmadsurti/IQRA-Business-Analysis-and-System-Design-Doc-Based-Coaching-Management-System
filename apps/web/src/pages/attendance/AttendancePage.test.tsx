import type { AttendanceOverview } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AttendancePage from './AttendancePage';
import { batchProgress } from './BatchCard';

const { getOverview, session } = vi.hoisted(() => ({
  getOverview: vi.fn(),
  session: { role: 'owner' as 'owner' | 'staff' },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { attendance: { overview: { $get: getOverview } } },
}));
vi.mock('@/lib/auth', () => ({ useSession: () => ({ user: { role: session.role } }) }));

const reply = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

const batch = (over: Partial<AttendanceOverview['batches'][number]>) => ({
  batchId: 'b1',
  name: 'Std 9 Maths',
  studentCount: 20,
  marked: false,
  present: 0,
  absent: 0,
  late: 0,
  excused: 0,
  ...over,
});
const overview = (
  batches: AttendanceOverview['batches'],
  date = '2026-12-13',
): AttendanceOverview => ({
  date,
  batches,
});

function renderPage(url = '/attendance') {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[url]}>
        <AttendancePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z'));
  getOverview.mockReset();
  session.role = 'owner';
});
afterEach(() => vi.useRealTimers());

describe('AttendancePage', () => {
  it('shows each batch with its status and the right button', async () => {
    getOverview.mockReturnValue(
      reply(
        overview([
          batch({ batchId: 'b1', name: 'Std 9 Maths', marked: true, present: 17, absent: 2 }),
          batch({ batchId: 'b2', name: 'Std 10 Science', studentCount: 12 }),
          batch({ batchId: 'b3', name: 'New batch', studentCount: 0 }),
        ]),
      ),
    );
    renderPage();

    expect(await screen.findByText('1 of 3 batches taken')).toBeInTheDocument();
    const taken = screen.getByRole('heading', { name: 'Std 9 Maths' }).closest('li') as HTMLElement;
    expect(within(taken).getByText('Taken')).toBeInTheDocument();
    expect(within(taken).getByText('Present').previousElementSibling).toHaveTextContent('17');
    expect(within(taken).getByText('Absent').previousElementSibling).toHaveTextContent('2');
    expect(within(taken).getByText('Not marked').previousElementSibling).toHaveTextContent('1');
    expect(within(taken).getByRole('link', { name: 'Review' })).toHaveAttribute(
      'href',
      '/attendance/b1?date=2026-12-13',
    );

    const open = screen
      .getByRole('heading', { name: 'Std 10 Science' })
      .closest('li') as HTMLElement;
    expect(within(open).getByText('Not taken')).toBeInTheDocument();
    expect(within(open).getByRole('link', { name: 'Take attendance' })).toHaveAttribute(
      'href',
      '/attendance/b2?date=2026-12-13',
    );

    const empty = screen.getByRole('heading', { name: 'New batch' }).closest('li') as HTMLElement;
    expect(within(empty).getByRole('link', { name: /Add students/ })).toHaveAttribute(
      'href',
      '/students/new',
    );
  });

  it('lets the owner open a past day and jump back to today', async () => {
    getOverview.mockReturnValue(reply(overview([batch({})])));
    const user = userEvent.setup();
    renderPage();
    const day = await screen.findByLabelText('Day');
    expect(day).toBeEnabled();
    expect(day).toHaveAttribute('max', '2026-12-13');

    fireEvent.change(day, { target: { value: '2026-12-10' } });
    expect(await screen.findByText('Thu, 10 Dec 2026')).toBeInTheDocument();
    expect(getOverview).toHaveBeenLastCalledWith({ query: { date: '2026-12-10' } });
    expect(screen.getByRole('link', { name: 'Take attendance' })).toHaveAttribute(
      'href',
      '/attendance/b1?date=2026-12-10',
    );

    await user.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(await screen.findByText(/Sun, 13 Dec 2026 · Today/)).toBeInTheDocument();
  });

  it('pins staff to today, with the date control disabled and explained', async () => {
    session.role = 'staff';
    getOverview.mockReturnValue(reply(overview([batch({})])));
    renderPage('/attendance?date=2026-12-01');
    const day = await screen.findByLabelText('Day');
    expect(day).toBeDisabled();
    expect(day).toHaveValue('2026-12-13');
    expect(screen.getByText(/Staff can take attendance for today only/)).toBeInTheDocument();
    expect(getOverview).toHaveBeenCalledWith({ query: { date: '2026-12-13' } });
  });

  it('points the owner to Settings when there are no batches', async () => {
    getOverview.mockReturnValue(reply(overview([])));
    renderPage();
    expect(await screen.findByText('No batches yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a batch' })).toHaveAttribute(
      'href',
      '/settings/batches',
    );
  });

  it('shows staff an explanation instead of an action when there are no batches', async () => {
    session.role = 'staff';
    getOverview.mockReturnValue(reply(overview([])));
    renderPage();
    expect(await screen.findByText(/Ask the owner to add a batch/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add a batch' })).not.toBeInTheDocument();
  });
});

describe('batchProgress', () => {
  it('counts students nobody has marked yet', () => {
    expect(batchProgress(batch({ marked: true, present: 17, absent: 2 }))).toEqual({
      marked: 19,
      unmarked: 1,
      base: 20,
    });
  });

  it('never goes negative when a student who left still has a mark', () => {
    expect(batchProgress(batch({ studentCount: 2, marked: true, present: 3 }))).toEqual({
      marked: 3,
      unmarked: 0,
      base: 3,
    });
  });
});
