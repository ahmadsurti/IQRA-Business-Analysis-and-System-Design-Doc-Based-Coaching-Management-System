import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import { CredentialsSheet } from './CredentialsSheet';

const credentials = { loginId: 'IQ0042', tempPassword: 'k7m2q9xp' };

function setup(props: Partial<Parameters<typeof CredentialsSheet>[0]> = {}) {
  const onClose = vi.fn();
  render(
    <ToastProvider>
      <CredentialsSheet
        student="Aarav Sharma"
        credentials={credentials}
        phone="9876543210"
        instituteName="IQRA Coaching"
        reset={false}
        onClose={onClose}
        {...props}
      />
    </ToastProvider>,
  );
  return { onClose, user: userEvent.setup() };
}

afterEach(() => vi.restoreAllMocks());

describe('CredentialsSheet', () => {
  it('shows the admission number as the login ID, the password, and that it is shown only now', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Login created' })).toBeInTheDocument();
    expect(screen.getByText('IQ0042')).toBeInTheDocument();
    expect(screen.getByText('k7m2q9xp')).toBeInTheDocument();
    expect(screen.getByText(/shown only now/i)).toBeInTheDocument();
  });

  it('says it is a reset when it is one', () => {
    setup({ reset: true });
    expect(screen.getByRole('dialog', { name: 'New temporary password' })).toBeInTheDocument();
    expect(screen.getByText(/signed out everywhere/i)).toBeInTheDocument();
  });

  it('copies the password on its own, after which closing needs no confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { onClose, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Copy temporary password' }));
    expect(await navigator.clipboard.readText()).toBe('k7m2q9xp');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('copies the login ID on its own and both together', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Copy login id' }));
    expect(await navigator.clipboard.readText()).toBe('IQ0042');
    await user.click(screen.getByRole('button', { name: 'Copy both' }));
    expect(await navigator.clipboard.readText()).toBe(
      'Login ID: IQ0042\nTemporary password: k7m2q9xp',
    );
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it("opens WhatsApp on the guardian's number with the login and this app's address", () => {
    setup();
    const href = screen.getByRole('link', { name: /whatsapp/i }).getAttribute('href') ?? '';
    expect(href).toContain('https://wa.me/919876543210?text=');
    const text = decodeURIComponent(href);
    expect(text).toContain('Login ID: IQ0042');
    expect(text).toContain('Temporary password: k7m2q9xp');
    expect(text).toContain(window.location.origin);
    expect(text).toContain('IQRA Coaching');
  });

  it('still opens WhatsApp, without a recipient, when no phone is known', () => {
    setup({ phone: null });
    const href = screen.getByRole('link', { name: /whatsapp/i }).getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/?text=')).toBe(true);
  });

  it('asks before closing a password that was never copied or shared, on Done and on Esc', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { onClose, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await user.keyboard('{Escape}');
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('counts sharing on WhatsApp as having saved it', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { onClose, user } = setup();
    // Stop jsdom trying to navigate to wa.me.
    const link = screen.getByRole('link', { name: /whatsapp/i });
    link.addEventListener('click', (e) => e.preventDefault());
    await user.click(link);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
