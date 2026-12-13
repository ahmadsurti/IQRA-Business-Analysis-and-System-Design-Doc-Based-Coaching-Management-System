import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import StudentImportPage from './StudentImportPage';

const { preview, commit, batchesGet } = vi.hoisted(() => ({
  preview: vi.fn(),
  commit: vi.fn(),
  batchesGet: vi.fn(),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: {
    students: { import: { preview: { $post: preview }, commit: { $post: commit } } },
    batches: { $get: batchesGet },
  },
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: { id: 'u1', role: 'owner', name: 'Owner', loginId: 'owner', mustChangePassword: false },
    institute: { name: 'IQRA Coaching' },
    students: [],
  }),
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const FILE = [
  'Student Name,Class,Parent Phone,Fee',
  'Asha Rao,Std 9,+91 98765 43210,1200',
  'Vikram Das,Std 77,98765 11111,',
  'Dev Nair,Std 9,9123456780,',
].join('\n');

const previewBody = {
  okCount: 2,
  errorCount: 1,
  rows: [
    { row: 1, ok: true, errors: [], warnings: [], name: 'Asha Rao', batch: 'Std 9' },
    {
      row: 2,
      ok: false,
      errors: ['batch: No active batch named "Std 77" this year'],
      warnings: [],
      name: 'Vikram Das',
      batch: 'Std 77',
    },
    {
      row: 3,
      ok: true,
      errors: [],
      warnings: ['Looks like Dev Nair (IQ0004), who is already a student'],
      name: 'Dev Nair',
      batch: 'Std 9',
    },
  ],
};

const committed = (...names: string[]) => ({
  created: names.map((name, i) => ({
    student: { id: `s${i}`, admissionNo: `IQ001${i}`, name, status: 'active', batches: [] },
    credentials: { loginId: `IQ001${i}`, tempPassword: `pw${i}k7m2q9` },
  })),
});

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/students/import', element: <StudentImportPage /> },
      { path: '/students', element: <p>Students list</p> },
    ],
    { initialEntries: ['/students/import'] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { router, client, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

async function upload(user: User, text = FILE, name = 'register.csv') {
  const input = document.querySelector('input[type=file]') as HTMLInputElement;
  const file = new File([text], name, { type: 'text/csv' });
  file.text = async () => text; // jsdom's File has no text()
  await user.upload(input, file);
}

async function toReview(user: User) {
  await upload(user);
  await user.click(await screen.findByRole('button', { name: 'Check 3 rows' }));
  await screen.findByRole('heading', { name: 'Check the rows' });
}

const stepOf = () => screen.getByRole('heading', { level: 2 }).textContent;

beforeEach(() => {
  preview.mockReset();
  commit.mockReset();
  batchesGet.mockReset();
  batchesGet.mockReturnValue(reply(200, { items: [] }));
  preview.mockReturnValue(reply(200, previewBody));
  commit.mockReturnValue(reply(201, committed('Asha Rao')));
});

describe('StudentImportPage', () => {
  it('starts on the file step and rejects a file that is not a CSV', async () => {
    const { user } = renderPage();
    expect(stepOf()).toBe('Choose your file');
    await upload(user, 'x', 'register.xlsx');
    expect(await screen.findByRole('alert')).toHaveTextContent(/not a CSV file/);
    expect(stepOf()).toBe('Choose your file');
  });

  it('says what is wrong with an empty file instead of moving on', async () => {
    const { user } = renderPage();
    await upload(user, 'name,batch\n');
    expect(await screen.findByRole('alert')).toHaveTextContent(/no students below it/);
  });

  it('matches the columns for the owner and blocks the check until the essentials are mapped', async () => {
    const { user } = renderPage();
    await upload(user);
    expect(await screen.findByRole('heading', { name: 'Match the columns' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Student name/)).toHaveDisplayValue('Student Name');
    expect(screen.getByLabelText(/^Batch/)).toHaveDisplayValue('Class');
    expect(screen.getByLabelText("Father's phone")).toHaveDisplayValue('Parent Phone');

    await user.selectOptions(screen.getByLabelText(/^Batch/), '');
    expect(screen.getByRole('button', { name: /Check 3 rows/ })).toBeDisabled();
    expect(screen.getByText('Choose the column that has the batch.')).toBeInTheDocument();
  });

  it('sends every row for checking with the phone normalised and the fee in paise', async () => {
    const { user } = renderPage();
    await toReview(user);
    expect(preview).toHaveBeenCalledTimes(1);
    const rows = preview.mock.calls[0]?.[0].json.rows;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      name: 'Asha Rao',
      batch: 'Std 9',
      fatherPhone: '9876543210',
      monthlyFee: 120000,
    });
    expect(commit).not.toHaveBeenCalled(); // nothing is saved by checking
  });

  it('shows what needs fixing, and leaves possible duplicates out unless ticked', async () => {
    const { user } = renderPage();
    await toReview(user);
    expect(screen.getByText('Batch: No active batch named "Std 77" this year')).toBeInTheDocument();
    expect(screen.getByText('1 row')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 1 student' })).toBeEnabled();

    await user.click(screen.getByLabelText(/Also import the 1 possible duplicate/));
    expect(screen.getByRole('button', { name: 'Import 2 students' })).toBeEnabled();
  });

  it('commits only the good rows, then shows each login once and holds the owner until they are saved', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { router, user } = renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Import 1 student' }));

    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    const sent = commit.mock.calls[0]?.[0].json.rows;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ name: 'Asha Rao', fatherPhone: '9876543210' });

    const table = await screen.findByRole('table', { name: /Login details/ });
    expect(within(table).getByText('IQ0010')).toBeInTheDocument();
    expect(within(table).getByText('pw0k7m2q9')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Send Asha Rao their login on WhatsApp/ }),
    ).toHaveAttribute('href', expect.stringContaining('https://wa.me/919876543210'));
    expect(screen.getByRole('button', { name: 'Import another file' })).toBeDisabled();

    // Leaving before saving asks first; saying no keeps the passwords on screen.
    await act(() => router.navigate('/students'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(router.state.location.pathname).toBe('/students/import');

    await user.click(screen.getByLabelText(/I have saved these logins/));
    expect(screen.getByRole('button', { name: 'Import another file' })).toBeEnabled();
    await act(() => router.navigate('/students'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/students');
    confirm.mockRestore();
  });

  it('keeps the passwords out of the query cache', async () => {
    const { client, user } = renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Import 1 student' }));
    await screen.findByRole('table', { name: /Login details/ });
    const held = JSON.stringify([
      ...client
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
      ...client
        .getMutationCache()
        .getAll()
        .map((m) => m.state.data),
    ]);
    expect(held).not.toContain('pw0k7m2q9');
  });

  it('says it cannot tell whether the import happened when the connection drops mid-save', async () => {
    commit.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    const { user } = renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Import 1 student' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/cannot tell if the import went through/);
    expect(within(alert).getByRole('link', { name: 'Open the student list' })).toHaveAttribute(
      'href',
      '/students',
    );
    expect(stepOf()).toBe('Check the rows'); // still here, nothing is lost
  });

  it('shows the server message and stays on the check step when the save is refused', async () => {
    commit.mockReturnValue(
      reply(409, { error: { code: 'CONFLICT', message: 'Std 9 stopped taking students' } }),
    );
    const { user } = renderPage();
    await toReview(user);
    await user.click(screen.getByRole('button', { name: 'Import 1 student' }));
    expect(await screen.findByText('Std 9 stopped taking students')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import 1 student' })).toBeEnabled();
  });
});
