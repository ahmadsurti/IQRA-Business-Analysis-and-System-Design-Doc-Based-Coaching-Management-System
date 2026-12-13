import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import NoticeNewPage from './NoticeNewPage';

const { post, listBatches } = vi.hoisted(() => ({ post: vi.fn(), listBatches: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { notices: { $post: post }, batches: { $get: listBatches } },
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const batch = (id: string, name: string, active = true) => ({
  id,
  academicYearId: 'y1',
  academicYearLabel: '2026-27',
  name,
  monthlyFee: 100000,
  active,
  studentCount: 10,
});

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/notices/new', element: <NoticeNewPage /> },
      { path: '/notices', element: <p>Notices list page</p> },
    ],
    { initialEntries: ['/notices/new'] },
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
  return { user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

// Paste, not type: one keystroke re-renders the form and its preview, and long text is slow key by key.
async function enter(user: User, label: RegExp, text: string) {
  await user.click(screen.getByLabelText(label));
  await user.paste(text);
}

async function fillBasics(user: User) {
  await enter(user, /^Title/, '  Holiday on Monday ');
  await enter(user, /^Message/, 'School is closed.\nSee https://example.com/plan');
}

beforeEach(() => {
  post.mockReset();
  listBatches.mockReset();
  listBatches.mockReturnValue(
    reply(200, {
      items: [batch('b1', 'Std 9'), batch('b2', 'Std 10 Maths'), batch('b3', 'Old', false)],
    }),
  );
  post.mockReturnValue(reply(201, { id: 'n1' }));
});

describe('NoticeNewPage', () => {
  it('posts to everyone with a clean body, then goes back to the notices list', async () => {
    const { user } = renderPage();
    await fillBasics(user);
    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith({
      json: {
        title: 'Holiday on Monday',
        body: 'School is closed.\nSee https://example.com/plan',
        audience: 'all',
        batchId: null,
        pinned: false,
        expiresOn: null,
      },
    });
    expect(await screen.findByText('Notices list page')).toBeInTheDocument();
    expect(screen.getByText('Notice posted to everyone.')).toBeInTheDocument();
  });

  it('sends the chosen batch, the pin and the expiry date, and offers only active batches', async () => {
    const { user } = renderPage();
    await fillBasics(user);
    await user.click(screen.getByRole('radio', { name: /One batch/ }));
    await screen.findByRole('option', { name: 'Std 10 Maths' });
    expect(screen.queryByRole('option', { name: 'Old' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Which batch/), 'b2');
    await user.click(screen.getByLabelText(/Pin to the top/));
    fireEvent.change(screen.getByLabelText(/Stop showing it/), { target: { value: '2099-01-31' } });
    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0]?.[0].json).toMatchObject({
      audience: 'batch',
      batchId: 'b2',
      pinned: true,
      expiresOn: '2099-01-31',
    });
    expect(await screen.findByText('Notice posted to Std 10 Maths.')).toBeInTheDocument();
  });

  it('does not send a batch that was picked and then abandoned for Everyone', async () => {
    const { user } = renderPage();
    await fillBasics(user);
    await user.click(screen.getByRole('radio', { name: /One batch/ }));
    await screen.findByRole('option', { name: 'Std 9' });
    await user.selectOptions(screen.getByLabelText(/Which batch/), 'b1');
    await user.click(screen.getByRole('radio', { name: /Everyone/ }));
    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0]?.[0].json).toMatchObject({ audience: 'all', batchId: null });
  });

  it('asks for a batch instead of posting a batch notice to nobody', async () => {
    const { user } = renderPage();
    await fillBasics(user);
    await user.click(screen.getByRole('radio', { name: /One batch/ }));
    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a batch');
    expect(post).not.toHaveBeenCalled();
  });

  it('does not post an empty notice', async () => {
    const { user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    expect(await screen.findByText('Enter a title')).toBeInTheDocument();
    expect(screen.getByText('Write the notice')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('counts characters against the limits and previews the notice as families will see it', async () => {
    const { user } = renderPage();
    expect(screen.getByText('0/100')).toBeInTheDocument();
    expect(screen.getByText('0/2000')).toBeInTheDocument();
    expect(screen.getByText('Your title appears here')).toBeInTheDocument();

    await enter(user, /^Title/, 'Test on Friday');
    await enter(user, /^Message/, 'Chapters 1 to 3');
    expect(screen.getByText('14/100')).toBeInTheDocument();
    expect(screen.getByText('15/2000')).toBeInTheDocument();
    const preview = screen.getByRole('complementary', { name: 'Preview' });
    expect(preview).toHaveTextContent('Test on Friday');
    expect(preview).toHaveTextContent('Chapters 1 to 3');
    expect(preview).toHaveTextContent('Everyone');

    await user.click(screen.getByLabelText(/Pin to the top/));
    expect(preview).toHaveTextContent('Pinned');
  });

  it('is honest that the alert goes only to families with notifications on', () => {
    renderPage();
    expect(
      screen.getByText(/Everyone else will\s+see the notice the next time they open IQRA/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /push/i })).not.toBeInTheDocument();
  });

  it('keeps the form and shows the server message when posting fails', async () => {
    post.mockReturnValue(
      reply(422, {
        error: {
          code: 'VALIDATION',
          message: 'Check the form',
          fields: { title: 'Pick a shorter title' },
        },
      }),
    );
    const { user } = renderPage();
    await fillBasics(user);
    await user.click(screen.getByRole('button', { name: 'Post notice' }));

    expect(await screen.findByText('Pick a shorter title')).toBeInTheDocument();
    expect(screen.queryByText('Notices list page')).not.toBeInTheDocument();
  });

  it('shows a retry when the batches cannot be loaded', async () => {
    listBatches.mockReturnValue(
      reply(500, { error: { code: 'ERROR', message: 'Batches are unavailable' } }),
    );
    const { user } = renderPage();
    await user.click(screen.getByRole('radio', { name: /One batch/ }));
    expect(await screen.findByText('Batches are unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
