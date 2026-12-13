import type { Notice } from '@iqra/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import NoticesPage from './NoticesPage';

const state = vi.hoisted(() => ({ role: 'owner' as 'owner' | 'staff' | 'family' }));
const { list, remove } = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn() }));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: { role: state.role },
    institute: { name: 'IQRA Coaching' },
  }),
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { notices: { $get: list, ':id': { $delete: remove } } },
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const notice = (over: Partial<Notice> = {}): Notice => ({
  id: 'n1',
  title: 'Holiday on Monday',
  body: 'School is closed.',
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

function renderPage() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter>
          <NoticesPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup() };
}

beforeEach(() => {
  state.role = 'owner';
  list.mockReset();
  remove.mockReset();
  list.mockReturnValue(reply(200, { items: [notice()] }));
  remove.mockReturnValue(reply(200, { ok: true }));
});

describe('NoticesPage', () => {
  it('shows each notice with its audience, author and when it was posted', async () => {
    list.mockReturnValue(
      reply(200, {
        items: [
          notice({ id: 'a', title: 'Fee reminder', pinned: true }),
          notice({
            id: 'b',
            title: 'Std 10 test',
            audience: 'batch',
            batchId: 'b1',
            batchName: 'Std 10 Maths',
          }),
          notice({ id: 'c', title: 'Old news', expired: true }),
        ],
      }),
    );
    renderPage();

    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(within(cards[0] as HTMLElement).getByText('Pinned')).toBeInTheDocument();
    expect(within(cards[0] as HTMLElement).getByText('Everyone')).toBeInTheDocument();
    expect(within(cards[0] as HTMLElement).getByText('Today · Meera Joshi')).toBeInTheDocument();
    expect(within(cards[1] as HTMLElement).getByText('Std 10 Maths')).toBeInTheDocument();
    expect(within(cards[2] as HTMLElement).getByText(/Expired/)).toBeInTheDocument();
  });

  it('keeps line breaks and turns https links into safe tappable links', async () => {
    list.mockReturnValue(
      reply(200, {
        items: [
          notice({
            body: 'Join the class:\nhttps://meet.example.com/abc.\n<img src=x onerror=alert(1)>',
          }),
        ],
      }),
    );
    renderPage();

    const link = await screen.findByRole('link', { name: 'https://meet.example.com/abc' });
    expect(link).toHaveAttribute('href', 'https://meet.example.com/abc');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    const card = screen.getByRole('article');
    expect(card.querySelector('img')).toBeNull();
    expect(card).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(card.querySelector('p')?.className).toContain('whitespace-pre-line');
  });

  it('lets the owner post and delete, and asks first', async () => {
    const { user } = renderPage();
    expect(await screen.findByRole('link', { name: /New notice/ })).toHaveAttribute(
      'href',
      '/notices/new',
    );

    await user.click(
      await screen.findByRole('button', { name: 'Delete notice: Holiday on Monday' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Delete this notice?' });
    expect(remove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete notice' }));

    await waitFor(() => expect(remove).toHaveBeenCalledWith({ param: { id: 'n1' } }));
    expect(await screen.findByText('Notice deleted.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // the list is refreshed so the notice disappears
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(1));
  });

  it('keeps the notice and says why when deleting fails', async () => {
    remove.mockReturnValue(
      reply(500, { error: { code: 'ERROR', message: 'Could not delete the notice' } }),
    );
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: /Delete notice: Holiday/ }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete notice' }),
    );

    expect(await screen.findByText('Could not delete the notice')).toBeInTheDocument();
  });

  it('lets staff post too', async () => {
    state.role = 'staff';
    renderPage();
    expect(await screen.findByRole('link', { name: /New notice/ })).toBeInTheDocument();
  });

  it('gives a family only the reading view', async () => {
    state.role = 'family';
    renderPage();
    expect(await screen.findByRole('article')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /New notice/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    expect(screen.getByText('Announcements from IQRA Coaching.')).toBeInTheDocument();
  });

  it('invites the owner to post when there is nothing yet', async () => {
    list.mockReturnValue(reply(200, { items: [] }));
    renderPage();
    expect(await screen.findByText('No notices yet')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /New notice/ })).toHaveLength(2);
  });

  it('tells a family there is nothing new, without a way to post', async () => {
    state.role = 'family';
    list.mockReturnValue(reply(200, { items: [] }));
    renderPage();
    expect(await screen.findByText('Nothing new right now')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /New notice/ })).not.toBeInTheDocument();
  });

  it('shows older notices a page at a time', async () => {
    list.mockReturnValue(
      reply(200, {
        items: Array.from({ length: 25 }, (_, i) => notice({ id: `n${i}`, title: `Notice ${i}` })),
      }),
    );
    const { user } = renderPage();
    expect(await screen.findAllByRole('article')).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: 'Show older notices (5 more)' }));
    expect(screen.getAllByRole('article')).toHaveLength(25);
    expect(screen.queryByRole('button', { name: /Show older/ })).not.toBeInTheDocument();
  });

  it('offers a retry when the notices cannot be loaded', async () => {
    list.mockReturnValueOnce(
      reply(500, { error: { code: 'ERROR', message: 'Notices are unavailable' } }),
    );
    const { user } = renderPage();
    expect(await screen.findByText('Notices are unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article')).toBeInTheDocument();
  });
});
