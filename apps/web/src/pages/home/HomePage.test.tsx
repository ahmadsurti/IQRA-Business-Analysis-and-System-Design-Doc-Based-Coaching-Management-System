import type { StudentSummary } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PushStatus } from '@/lib/pwa';
import { ToastProvider } from '@/ui';
import HomePage from './HomePage';

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'staff' | 'family',
  active: null as StudentSummary | null,
  platform: 'android' as 'ios' | 'android' | 'desktop',
  installed: false,
  canPrompt: false,
  push: 'denied' as PushStatus,
}));
const m = vi.hoisted(() => ({
  overview: vi.fn(),
  exams: vi.fn(),
  notices: vi.fn(),
  feesDashboard: vi.fn(),
  statement: vi.fn(),
  attendance: vi.fn(),
  results: vi.fn(),
  enablePush: vi.fn(),
  install: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  ByRole: (p: Record<string, ReactNode>) => p[state.role],
  useSession: () => ({
    user: { role: state.role, name: 'Meera Joshi' },
    institute: { name: 'IQRA Coaching', phone: '9876543210' },
  }),
  useActiveStudent: () => ({ active: state.active, students: [], setActiveId: () => {} }),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    attendance: { overview: { $get: m.overview } },
    exams: { $get: m.exams },
    notices: { $get: m.notices },
    fees: { dashboard: { $get: m.feesDashboard } },
    students: {
      ':id': {
        fees: { $get: m.statement },
        attendance: { $get: m.attendance },
        results: { $get: m.results },
      },
    },
  },
}));
vi.mock('@/lib/pwa', () => ({
  useInstall: () => ({
    installed: state.installed,
    canPrompt: state.canPrompt,
    platform: state.platform,
    install: m.install,
  }),
  getPushStatus: () => Promise.resolve(state.push),
  enablePush: m.enablePush,
  disablePush: vi.fn(),
  platform: () => state.platform,
  isStandalone: () => state.installed,
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });
const failure = (message: string) => reply(500, { error: { code: 'ERROR', message } });

const batchRow = (over = {}) => ({
  batchId: 'b1',
  name: 'Std 10 Maths',
  studentCount: 12,
  marked: true,
  present: 10,
  absent: 2,
  late: 0,
  excused: 0,
  ...over,
});
const notice = (id: string, over = {}) => ({
  id,
  title: `Notice ${id}`,
  body: `Body of ${id}`,
  audience: 'all',
  batchId: null,
  batchName: null,
  pinned: false,
  expiresOn: null,
  expired: false,
  createdAt: new Date().toISOString(),
  createdByName: 'Meera Joshi',
  ...over,
});
const summary = (over = {}) => ({
  totalCharged: 0,
  dueToDate: 0,
  paid: 0,
  outstanding: 0,
  advance: 0,
  paidThrough: null,
  overdueMonths: 0,
  oldestOverdueOn: null,
  nextDue: null,
  ...over,
});
const child: StudentSummary = {
  id: 's1',
  admissionNo: 'IQ0007',
  name: 'Aarav Shah',
  status: 'active',
  batches: [],
};

function renderHome() {
  const { container } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter>
          <HomePage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), container };
}

const attendanceSection = () => within(screen.getByRole('region', { name: 'Attendance today' }));

beforeEach(() => {
  localStorage.clear();
  Object.assign(state, {
    role: 'owner',
    active: child,
    platform: 'android',
    installed: false,
    canPrompt: false,
    push: 'denied',
  });
  for (const fn of Object.values(m)) fn.mockReset();
  m.overview.mockReturnValue(
    reply(200, {
      date: '2026-12-13',
      batches: [
        batchRow(),
        batchRow({
          batchId: 'b2',
          name: 'Std 9',
          studentCount: 8,
          marked: false,
          present: 0,
          absent: 0,
        }),
      ],
    }),
  );
  m.exams.mockReturnValue(reply(200, { items: [] }));
  m.notices.mockReturnValue(
    reply(200, {
      items: [
        notice('1'),
        notice('2', { expired: true }),
        notice('3', { batchName: 'Std 9', pinned: true }),
        notice('4'),
        notice('5'),
      ],
    }),
  );
  m.feesDashboard.mockReturnValue(
    reply(200, {
      today: '2026-12-13',
      month: '2026-12',
      collectedToday: 450000,
      collectedThisMonth: 3200000,
      totalOutstanding: 1250000,
      studentsWithDues: 4,
      overdueStudents: 3,
      recentPayments: [],
    }),
  );
  m.statement.mockReturnValue(
    reply(200, {
      student: child,
      plan: { id: 'p' },
      summary: summary({ outstanding: 300000, overdueMonths: 2, oldestOverdueOn: '2026-11-05' }),
      lines: [],
      voidedCharges: [],
      payments: [],
      institute: {},
    }),
  );
  m.attendance.mockReturnValue(
    reply(200, {
      month: '2026-12',
      days: [
        { date: '2026-12-01', status: 'P', batchName: 'Std 10', title: null },
        { date: '2026-12-02', status: 'A', batchName: 'Std 10', title: null },
        { date: '2026-12-03', status: 'L', batchName: 'Std 10', title: null },
      ],
      totals: { P: 1, A: 1, L: 1, E: 0, total: 3, percent: 66.7 },
    }),
  );
  m.results.mockReturnValue(
    reply(200, {
      items: [
        {
          exam: { id: 'e1', title: 'Unit Test 2', heldOn: '2026-12-02', batchName: 'Std 10' },
          subjects: [],
          total: 85,
          maxTotal: 100,
          percent: 85,
          rank: 2,
          rankedOf: 20,
          classAverage: 60,
          highestTotal: 95,
        },
        {
          exam: { id: 'e0', title: 'Unit Test 1', heldOn: '2026-11-02', batchName: 'Std 10' },
          subjects: [],
          total: 70,
          maxTotal: 100,
          percent: 70,
          rank: 5,
          rankedOf: 20,
          classAverage: 60,
          highestTotal: 95,
        },
      ],
    }),
  );
});

describe('owner Home', () => {
  it('greets by first name and leads with the four quick actions', async () => {
    renderHome();
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      /^(Hello|Good morning|Good afternoon|Good evening), Meera$/,
    );
    const actions = within(screen.getByRole('navigation', { name: 'Quick actions' }));
    expect(actions.getByRole('link', { name: 'Record payment' })).toHaveAttribute(
      'href',
      '/fees/pay',
    );
    expect(actions.getByRole('link', { name: 'Add student' })).toHaveAttribute(
      'href',
      '/students/new',
    );
    expect(actions.getByRole('link', { name: 'Post notice' })).toHaveAttribute(
      'href',
      '/notices/new',
    );
    expect(actions.getByRole('link', { name: 'Take attendance' })).toHaveAttribute(
      'href',
      '/attendance',
    );
  });

  it("shows today's and this month's money and sends the owner to the dues", async () => {
    renderHome();
    expect(await screen.findByText('₹4,500')).toBeInTheDocument();
    expect(screen.getByText('₹32,000')).toBeInTheDocument();
    expect(screen.getByText('Collected in Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('students')).toBeInTheDocument();
    expect(screen.getByText('₹12,500')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /See who owes/ })).toHaveAttribute('href', '/fees');
  });

  it('celebrates when nobody is overdue', async () => {
    m.feesDashboard.mockReturnValue(
      reply(200, {
        today: '',
        month: '2026-12',
        collectedToday: 0,
        collectedThisMonth: 0,
        totalOutstanding: 0,
        studentsWithDues: 0,
        overdueStudents: 0,
        recentPayments: [],
      }),
    );
    renderHome();
    expect(await screen.findByText('Nobody is overdue')).toBeInTheDocument();
    expect(screen.getByText('Every fee due so far has been paid.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /See who owes/ })).not.toBeInTheDocument();
  });

  it('lists every batch with whether attendance is taken, each linking to that batch', async () => {
    renderHome();
    const taken = await screen.findByRole('link', { name: /Std 10 Maths/ });
    expect(taken).toHaveAttribute('href', '/attendance/b1');
    expect(taken).toHaveTextContent('10 present · 2 absent');
    expect(within(taken).getByText('Taken')).toBeInTheDocument();
    const open = attendanceSection().getByRole('link', { name: /Std 9/ });
    expect(open).toHaveAttribute('href', '/attendance/b2');
    expect(open).toHaveTextContent('8 students · not taken yet');
  });

  it('shows the latest three live notices, not expired ones', async () => {
    renderHome();
    const section = within(await screen.findByRole('region', { name: 'Latest notices' }));
    await section.findByText('Notice 1');
    expect(section.getAllByRole('link', { name: /Notice \d/ })).toHaveLength(3);
    expect(section.queryByText('Notice 2')).not.toBeInTheDocument();
    expect(section.getByRole('link', { name: 'All notices' })).toHaveAttribute('href', '/notices');
  });

  it('keeps the rest of the page when one section fails, and can retry it', async () => {
    m.feesDashboard.mockReturnValueOnce(failure('Fees are unavailable'));
    const { user } = renderHome();
    expect(await screen.findByText('Fees are unavailable')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Std 10 Maths/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('₹4,500')).toBeInTheDocument();
  });

  it('invites the owner to add a batch when there are none', async () => {
    m.overview.mockReturnValue(reply(200, { date: '2026-12-13', batches: [] }));
    renderHome();
    expect(await screen.findByText('No batches yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a batch' })).toHaveAttribute(
      'href',
      '/settings/batches',
    );
  });

  it('invites the owner to post the first notice', async () => {
    m.notices.mockReturnValue(reply(200, { items: [] }));
    renderHome();
    expect(await screen.findByRole('link', { name: 'Post a notice' })).toHaveAttribute(
      'href',
      '/notices/new',
    );
  });
});

describe('staff Home', () => {
  beforeEach(() => {
    state.role = 'staff';
  });

  it('has the attendance to take and exams that need marks, and no money anywhere', async () => {
    m.exams.mockReturnValue(
      reply(200, {
        items: [
          {
            id: 'e1',
            title: 'Unit Test 3',
            heldOn: '2026-12-10',
            batchId: 'b1',
            batchName: 'Std 10 Maths',
            status: 'draft',
            subjectCount: 3,
            maxTotal: 100,
            markedCount: 12,
            completeCount: 9,
            studentCount: 20,
          },
        ],
      }),
    );
    const { container } = renderHome();

    await screen.findByRole('link', { name: /Std 10 Maths/ });
    expect(attendanceSection().getByRole('link', { name: /Std 9/ })).toHaveAttribute(
      'href',
      '/attendance/b2',
    );
    const exam = await screen.findByRole('link', { name: /Unit Test 3/ });
    expect(exam).toHaveAttribute('href', '/exams/e1');
    expect(exam).toHaveTextContent('9 of 20 complete');
    expect(exam).toHaveTextContent('Std 10 Maths · held 10 Dec 2026');
    expect(m.exams).toHaveBeenCalledWith({ query: { status: 'draft' } });

    expect(m.feesDashboard).not.toHaveBeenCalled();
    expect(m.statement).not.toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/₹/);
    expect(screen.queryByRole('link', { name: /Record payment/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add a batch' })).not.toBeInTheDocument();
  });

  it('says so when no exam is waiting for marks', async () => {
    renderHome();
    expect(await screen.findByText('All caught up')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New exam/ })).toHaveAttribute('href', '/exams/new');
  });

  it('tells staff to ask the owner when there are no batches', async () => {
    m.overview.mockReturnValue(reply(200, { date: '2026-12-13', batches: [] }));
    renderHome();
    expect(await screen.findByText(/Ask the owner to add a batch/)).toBeInTheDocument();
  });
});

describe('family Home', () => {
  beforeEach(() => {
    state.role = 'family';
  });

  it('summarises fees, attendance and the latest result for the active child', async () => {
    renderHome();
    expect(screen.getByText('Here is how Aarav is doing.')).toBeInTheDocument();

    const fees = await screen.findByRole('link', { name: /₹3,000 due/ });
    expect(fees).toHaveAttribute('href', '/fees');
    expect(fees).toHaveTextContent('Since 5 Nov 2026 · 2 months overdue');

    const attendance = await screen.findByRole('link', { name: /66.7%/ });
    expect(attendance).toHaveAttribute('href', '/attendance');
    expect(attendance).toHaveTextContent('1 present · 1 absent · 1 late');
    for (const label of ['1 Dec 2026: Present', '2 Dec 2026: Absent', '3 Dec 2026: Late']) {
      expect(within(attendance).getByRole('img', { name: label })).toBeInTheDocument();
    }

    const result = await screen.findByRole('link', { name: /Unit Test 2/ });
    expect(result).toHaveAttribute('href', '/results');
    expect(result).toHaveTextContent('85%');
    expect(result).toHaveTextContent('Rank 2 of 20');
    expect(result).toHaveTextContent('85 of 100 marks · 2 Dec 2026');

    expect(m.statement).toHaveBeenCalledWith({ param: { id: 's1' } });
    expect(m.feesDashboard).not.toHaveBeenCalled();
  });

  it('stamps the fees card PAID once the account is square', async () => {
    m.statement.mockReturnValue(
      reply(200, {
        student: child,
        plan: { id: 'p' },
        summary: summary({ paidThrough: '2026-12' }),
        lines: [],
        voidedCharges: [],
        payments: [],
        institute: {},
      }),
    );
    renderHome();
    const fees = await screen.findByRole('link', { name: /Paid through Dec 2026/ });
    expect(within(fees).getByText('Paid')).toBeInTheDocument();
  });

  it('shows friendly empty states for a new child', async () => {
    m.attendance.mockReturnValue(
      reply(200, {
        month: '2026-12',
        days: [],
        totals: { P: 0, A: 0, L: 0, E: 0, total: 0, percent: null },
      }),
    );
    m.results.mockReturnValue(reply(200, { items: [] }));
    m.notices.mockReturnValue(reply(200, { items: [] }));
    renderHome();
    expect(
      await screen.findByText('No classes have been marked yet this month.'),
    ).toBeInTheDocument();
    expect(await screen.findByText(/No results have been published yet/)).toBeInTheDocument();
    expect(await screen.findByText('No notices yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Post a notice' })).not.toBeInTheDocument();
  });

  it('shows the three latest notices and links to all of them', async () => {
    renderHome();
    const section = within(await screen.findByRole('region', { name: 'Latest notices' }));
    expect(await section.findAllByRole('link', { name: /Notice \d/ })).toHaveLength(3);
    expect(section.getByRole('link', { name: 'All notices' })).toHaveAttribute('href', '/notices');
  });

  it('lets one failing card be retried without hiding the others', async () => {
    m.attendance.mockReturnValueOnce(failure('Attendance is unavailable'));
    const { user } = renderHome();
    expect(await screen.findByText('Attendance is unavailable')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /₹3,000 due/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /66.7%/ })).toBeInTheDocument();
  });

  it('asks the family to contact the office when no child is linked', async () => {
    state.active = null;
    renderHome();
    expect(await screen.findByText('No student linked yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call the office/ })).toHaveAttribute(
      'href',
      'tel:9876543210',
    );
    expect(m.statement).not.toHaveBeenCalled();
    expect(m.attendance).not.toHaveBeenCalled();
  });

  describe('nudges', () => {
    it('shows how to install on a phone, and remembers "Not now"', async () => {
      const { user } = renderHome();
      const nudge = await screen.findByRole('complementary');
      expect(within(nudge).getByRole('link', { name: 'Show me how' })).toHaveAttribute(
        'href',
        '/install',
      );
      await user.click(within(nudge).getByRole('button', { name: 'Not now' }));
      expect(screen.queryByText('Add IQRA to your home screen')).not.toBeInTheDocument();
      expect(localStorage.getItem('iqra.nudge.install')).toBe('1');
    });

    it('stays quiet once dismissed, on a computer, and when already installed', async () => {
      localStorage.setItem('iqra.nudge.install', '1');
      renderHome();
      await screen.findByRole('link', { name: /₹3,000 due/ });
      expect(screen.queryByText('Add IQRA to your home screen')).not.toBeInTheDocument();
    });

    it.each([
      ['on a computer', { platform: 'desktop' }],
      ['when already installed', { installed: true }],
    ])('does not offer to install %s', async (_name, change) => {
      Object.assign(state, change);
      renderHome();
      await screen.findByRole('link', { name: /₹3,000 due/ });
      expect(screen.queryByText('Add IQRA to your home screen')).not.toBeInTheDocument();
    });

    it('installs with the browser prompt when it is available', async () => {
      state.canPrompt = true;
      m.install.mockResolvedValue(true);
      const { user } = renderHome();
      await user.click(await screen.findByRole('button', { name: 'Add to home screen' }));
      expect(m.install).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(screen.queryByText('Add IQRA to your home screen')).not.toBeInTheDocument(),
      );
    });

    it('offers to turn notifications on only while they can be turned on', async () => {
      state.push = 'off';
      m.enablePush.mockResolvedValue('on');
      const { user } = renderHome();
      expect(await screen.findByText('Turn on notifications')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Turn on' }));
      expect(m.enablePush).toHaveBeenCalledTimes(1);
      await waitFor(() =>
        expect(screen.queryByText('Turn on notifications')).not.toBeInTheDocument(),
      );
    });

    it.each(['on', 'denied', 'unsupported', 'unconfigured'] as const)(
      'does not nag about notifications when the status is %s',
      async (push) => {
        state.push = push;
        renderHome();
        await screen.findByRole('link', { name: /₹3,000 due/ });
        expect(screen.queryByText('Turn on notifications')).not.toBeInTheDocument();
      },
    );
  });
});
