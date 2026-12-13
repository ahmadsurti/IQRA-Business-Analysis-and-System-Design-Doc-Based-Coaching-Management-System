import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PushStatus } from '@/lib/pwa';
import { ToastProvider } from '@/ui';
import AccountPage from './AccountPage';

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'staff' | 'family',
  platform: 'android' as 'ios' | 'android' | 'desktop',
  standalone: false,
  push: 'off' as PushStatus,
}));
const { changePassword, logout, enablePush, disablePush } = vi.hoisted(() => ({
  changePassword: vi.fn(),
  logout: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  useSession: () => ({
    user: {
      id: 'u1',
      role: state.role,
      name: 'Meera Joshi',
      loginId: 'iq0042',
      mustChangePassword: false,
    },
    institute: { name: 'IQRA Coaching' },
    students: [{ id: 's1', name: 'Aarav Shah' }],
  }),
  useLogout: () => logout,
}));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { auth: { 'change-password': { $post: changePassword } } },
}));
vi.mock('@/lib/pwa', () => ({
  getPushStatus: () => Promise.resolve(state.push),
  enablePush,
  disablePush,
  platform: () => state.platform,
  isStandalone: () => state.standalone,
}));
vi.mock('@/pages/public/InstallGuide', () => ({ InstallGuide: () => <p>Install guide</p> }));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/account', element: <AccountPage /> },
      { path: '/login', element: <p>Sign in page</p> },
    ],
    { initialEntries: ['/account'] },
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

beforeEach(() => {
  state.role = 'owner';
  state.platform = 'android';
  state.standalone = false;
  state.push = 'off';
  for (const fn of [changePassword, logout, enablePush, disablePush]) fn.mockReset();
  changePassword.mockReturnValue(reply(200, { ok: true }));
  logout.mockResolvedValue(undefined);
});

async function submitPasswords(
  user: ReturnType<typeof userEvent.setup>,
  current: string,
  next: string,
) {
  await user.type(screen.getByLabelText('Current password'), current);
  await user.type(screen.getByLabelText('New password'), next);
  await user.click(screen.getByRole('button', { name: 'Change password' }));
}

describe('AccountPage profile', () => {
  it('shows who is signed in and where they can go from here', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Meera Joshi' })).toBeInTheDocument();
    expect(screen.getByText('Owner')).toBeInTheDocument();
    expect(screen.getByText('IQ0042')).toBeInTheDocument();
    expect(screen.getByText('IQRA Coaching')).toBeInTheDocument();
    expect(screen.getByText('Install guide')).toBeInTheDocument();
    // the phone back link and the desktop breadcrumb
    for (const link of screen.getAllByRole('link', { name: 'Home' }))
      expect(link).toHaveAttribute('href', '/');
    expect(screen.getByText(/Web browser/)).toBeInTheDocument();
  });

  it('names the student on a family login', () => {
    state.role = 'family';
    renderPage();
    expect(screen.getByText('Student / parent')).toBeInTheDocument();
    expect(screen.getByText('Aarav Shah')).toBeInTheDocument();
  });

  it('signs out and lands on the sign-in page', async () => {
    const { user } = renderPage();
    await user.click(screen.getByRole('button', { name: /Sign out/ }));
    expect(await screen.findByText('Sign in page')).toBeInTheDocument();
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

describe('AccountPage change password', () => {
  it('changes the password, clears the form and says other devices were signed out', async () => {
    const { user } = renderPage();
    await submitPasswords(user, 'old-password', 'brand-new-pass');

    await waitFor(() =>
      expect(changePassword).toHaveBeenCalledWith({
        json: { currentPassword: 'old-password', newPassword: 'brand-new-pass' },
      }),
    );
    expect(await screen.findByText(/you have been signed out/)).toBeInTheDocument();
    expect(screen.getByText('Password changed.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(screen.getByLabelText('New password')).toHaveValue('');
  });

  it('shows the server message on the current-password field when it is wrong', async () => {
    const message = 'Your current password is wrong';
    changePassword.mockReturnValue(
      reply(400, {
        error: { code: 'BAD_CURRENT_PASSWORD', message, fields: { currentPassword: message } },
      }),
    );
    const { user } = renderPage();
    await submitPasswords(user, 'not-my-password', 'brand-new-pass');

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(/you have been signed out/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveValue('brand-new-pass');
  });

  it('shows a general failure above the button', async () => {
    changePassword.mockReturnValue(
      reply(500, { error: { code: 'ERROR', message: 'Please try again later' } }),
    );
    const { user } = renderPage();
    await submitPasswords(user, 'old-password', 'brand-new-pass');
    expect(await screen.findByRole('alert')).toHaveTextContent('Please try again later');
  });

  it('does not call the server for a too-short or empty password', async () => {
    const { user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Enter your current password')).toBeInTheDocument();
    await submitPasswords(user, 'old-password', 'short');
    expect(await screen.findByText('Use at least 8 characters')).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('can reveal what was typed', async () => {
    const { user } = renderPage();
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'password');
    await user.click(screen.getByLabelText('Show passwords'));
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText('Current password')).toHaveAttribute('type', 'text');
  });
});

describe('AccountPage notifications', () => {
  it('turns notifications on and then off again', async () => {
    enablePush.mockResolvedValue('on');
    disablePush.mockResolvedValue(undefined);
    const { user } = renderPage();

    await user.click(await screen.findByRole('button', { name: /Turn on notifications/ }));
    expect(enablePush).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('This device gets alerts')).toBeInTheDocument();
    expect(screen.getByText('Notifications are on for this device.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Turn off/ }));
    await waitFor(() => expect(disablePush).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('button', { name: /Turn on notifications/ }),
    ).toBeInTheDocument();
  });

  it('shows that it is already on', async () => {
    state.push = 'on';
    renderPage();
    expect(await screen.findByText('This device gets alerts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Turn on notifications/ })).not.toBeInTheDocument();
  });

  it('explains how to unblock notifications on Android', async () => {
    state.push = 'denied';
    renderPage();
    expect(
      await screen.findByText('Notifications are blocked in your browser settings'),
    ).toBeInTheDocument();
    expect(screen.getByText(/lock or settings icon next to the address bar/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Turn on notifications/ })).not.toBeInTheDocument();
  });

  it('points an iPhone user to the Settings app when blocked', async () => {
    state.push = 'denied';
    state.platform = 'ios';
    renderPage();
    expect(await screen.findByText(/Open the Settings app/)).toBeInTheDocument();
  });

  it('explains how to unblock on a computer too', async () => {
    state.push = 'denied';
    state.platform = 'desktop';
    renderPage();
    expect(await screen.findByText(/lock icon at the left of the address bar/)).toBeInTheDocument();
  });

  it('tells an iPhone browser user to add IQRA to the Home Screen first', async () => {
    state.push = 'unsupported';
    state.platform = 'ios';
    renderPage();
    expect(
      await screen.findByText('On iPhone, add IQRA to your Home Screen first'),
    ).toBeInTheDocument();
  });

  it('says plainly when the browser cannot show alerts', async () => {
    state.push = 'unsupported';
    state.platform = 'desktop';
    renderPage();
    expect(await screen.findByText('This browser cannot show alerts')).toBeInTheDocument();
  });

  it('says when the institute has not set alerts up', async () => {
    state.push = 'unconfigured';
    renderPage();
    expect(await screen.findByText('Alerts are not set up yet')).toBeInTheDocument();
  });

  it('keeps the card calm when turning on fails', async () => {
    enablePush.mockRejectedValue(new Error('Cannot reach the server'));
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: /Turn on notifications/ }));
    expect(await screen.findByText('Cannot reach the server')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Turn on notifications/ })).toBeEnabled();
  });
});
