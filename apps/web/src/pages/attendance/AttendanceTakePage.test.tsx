import type { RosterResponse } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import AttendanceTakePage from './AttendanceTakePage';

const { getRoster, putSession, session } = vi.hoisted(() => ({
  getRoster: vi.fn(),
  putSession: vi.fn(),
  session: { role: 'staff' as 'owner' | 'staff' },
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { attendance: { roster: { $get: getRoster }, session: { $put: putSession } } },
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({ user: { role: session.role }, institute: { name: 'IQRA Coaching' } }),
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const TODAY = '2026-12-13';
const student = (
  id: string,
  name: string,
  status: RosterResponse['students'][number]['status'],
) => ({
  studentId: id,
  admissionNo: `IQ000${id.slice(1)}`,
  name,
  status,
  contactName: id === 's1' ? 'Meera Shah' : null,
  contactPhone: id === 's1' ? '9876543210' : null,
});
const roster = (over: Partial<RosterResponse> = {}): RosterResponse => ({
  batch: { id: 'b1', name: 'Std 9 Maths' },
  date: TODAY,
  slot: 1,
  session: null,
  editable: true,
  lockedReason: null,
  students: [
    student('s1', 'Aarav Shah', null),
    student('s2', 'Diya Patel', null),
    student('s3', 'Kabir Khan', null),
  ],
  ...over,
});

function renderPage(date = TODAY) {
  const router = createMemoryRouter(
    [
      { path: '/attendance/:batchId', element: <AttendanceTakePage /> },
      { path: '/attendance', element: <p>Attendance overview page</p> },
    ],
    { initialEntries: [`/attendance/b1?date=${date}`] },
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

const rowOf = (name: string) => screen.getByRole('group', { name: `Attendance for ${name}` });
const choose = (name: string, label: 'Present' | 'Absent') =>
  within(rowOf(name)).getByRole('button', { name: label });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T06:00:00Z')); // 11:30 in Kolkata, the same day
  getRoster.mockReset();
  putSession.mockReset();
  session.role = 'staff';
  getRoster.mockReturnValue(reply(200, roster()));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AttendanceTakePage', () => {
  it('starts with nobody marked and nothing to save', async () => {
    renderPage();
    await screen.findByText('Aarav Shah');
    expect(screen.getByRole('button', { name: 'Save attendance' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      /0\s*Present\s*0\s*Absent\s*3\s*Not marked/,
    );
    expect(choose('Aarav Shah', 'Present')).toHaveAttribute('aria-pressed', 'false');
    expect(choose('Aarav Shah', 'Absent')).toHaveAttribute('aria-pressed', 'false');
  });

  it('mark all present, tap one absentee, save: sends every mark and offers the WhatsApp message', async () => {
    const saved = roster({
      session: {
        id: 'x1',
        title: null,
        takenByName: 'Rizwan',
        updatedAt: '2026-12-13T06:00:00.000Z',
      },
      students: [
        student('s1', 'Aarav Shah', 'A'),
        student('s2', 'Diya Patel', 'P'),
        student('s3', 'Kabir Khan', 'P'),
      ],
    });
    putSession.mockReturnValue(reply(200, saved));
    const { user } = renderPage();
    await screen.findByText('Aarav Shah');

    await user.click(screen.getByRole('button', { name: 'Mark all present' }));
    expect(choose('Kabir Khan', 'Present')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(
      /3\s*Present\s*0\s*Absent\s*0\s*Not marked/,
    );

    await user.click(choose('Aarav Shah', 'Absent'));
    expect(choose('Aarav Shah', 'Absent')).toHaveAttribute('aria-pressed', 'true');
    expect(choose('Aarav Shah', 'Present')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('status')).toHaveTextContent(/2\s*Present\s*1\s*Absent/);
    expect(screen.queryByRole('heading', { name: 'Absentees' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save attendance' }));
    await waitFor(() => expect(putSession).toHaveBeenCalledTimes(1));
    expect(putSession).toHaveBeenCalledWith({
      json: {
        batchId: 'b1',
        date: TODAY,
        slot: 1,
        marks: [
          { studentId: 's1', status: 'A' },
          { studentId: 's2', status: 'P' },
          { studentId: 's3', status: 'P' },
        ],
      },
    });

    expect(await screen.findByText('Saved: 2 present, 1 absent.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Absentees' })).toBeInTheDocument();
    const wa = screen.getByRole('link', { name: /Message Aarav Shah's parent/ });
    const href = new URL(wa.getAttribute('href') ?? '');
    expect(href.origin + href.pathname).toBe('https://wa.me/919876543210');
    expect(href.searchParams.get('text')).toContain(
      'Aarav Shah was absent from Std 9 Maths on 13 Dec 2026',
    );
    expect(screen.getByText(/Saved .* by Rizwan/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Done' })).toHaveAttribute('href', '/attendance');
    expect(screen.queryByRole('button', { name: 'Save attendance' })).not.toBeInTheDocument();
  });

  it('asks before saving when some students are not marked', async () => {
    putSession.mockReturnValue(reply(200, roster()));
    const { user } = renderPage();
    await screen.findByText('Aarav Shah');

    await user.click(choose('Aarav Shah', 'Absent'));
    await user.click(screen.getByRole('button', { name: 'Save attendance' }));
    expect(putSession).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Some students are not marked' });
    expect(dialog).toHaveTextContent('2 students have no mark yet');

    await user.click(within(dialog).getByRole('button', { name: 'Save anyway' }));
    await waitFor(() => expect(putSession).toHaveBeenCalledTimes(1));
    expect(putSession.mock.calls[0]?.[0].json.marks).toEqual([{ studentId: 's1', status: 'A' }]);
  });

  it('keeps the marks and says why when the save is refused', async () => {
    putSession.mockReturnValue(
      reply(403, {
        error: { code: 'ATTENDANCE_LOCKED', message: 'Only the owner can change past attendance' },
      }),
    );
    const { user } = renderPage();
    await screen.findByText('Aarav Shah');
    await user.click(screen.getByRole('button', { name: 'Mark all present' }));
    await user.click(screen.getByRole('button', { name: 'Save attendance' }));

    expect(
      await screen.findByText('Only the owner can change past attendance'),
    ).toBeInTheDocument();
    expect(choose('Aarav Shah', 'Present')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Save attendance' })).toBeEnabled();
  });

  it('asks before leaving with unsaved marks', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { user } = renderPage();
    await screen.findByText('Aarav Shah');
    await user.click(choose('Aarav Shah', 'Absent'));

    await user.click(screen.getAllByRole('link', { name: 'Attendance' })[0] as HTMLElement);
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(screen.queryByText('Attendance overview page')).not.toBeInTheDocument();
    expect(choose('Aarav Shah', 'Absent')).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a locked day read-only with the reason and the saved absentees', async () => {
    getRoster.mockReturnValue(
      reply(
        200,
        roster({
          date: '2026-12-10',
          editable: false,
          lockedReason: 'Only the owner can change past attendance',
          students: [
            student('s1', 'Aarav Shah', 'P'),
            student('s2', 'Diya Patel', 'A'),
            student('s3', 'Kabir Khan', null),
          ],
        }),
      ),
    );
    renderPage('2026-12-10');
    expect(await screen.findByRole('note')).toHaveTextContent(
      'Only the owner can change past attendance',
    );
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save|Mark/ })).not.toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Students' });
    expect(within(list).getByText('Present')).toBeInTheDocument();
    expect(within(list).getByText('Absent')).toBeInTheDocument();
    expect(within(list).getByText('Not marked')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Message Diya Patel's parent/ })).toBeInTheDocument();
  });

  it('tells the owner that changing a past day is audited', async () => {
    session.role = 'owner';
    getRoster.mockReturnValue(reply(200, roster({ date: '2026-12-10' })));
    renderPage('2026-12-10');
    expect(await screen.findByRole('note')).toHaveTextContent(/recorded in the audit log/);
    expect(screen.getByRole('button', { name: 'Mark all present' })).toBeInTheDocument();
  });

  it('handles a batch with no students', async () => {
    getRoster.mockReturnValue(reply(200, roster({ students: [] })));
    renderPage();
    expect(await screen.findByText('No students in Std 9 Maths')).toBeInTheDocument();
    expect(screen.getByText(/Ask the owner to add students/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save attendance' })).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the roster cannot load', async () => {
    getRoster.mockReturnValue(
      reply(404, { error: { code: 'NOT_FOUND', message: 'Batch not found' } }),
    );
    renderPage();
    expect(await screen.findByText('Batch not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
