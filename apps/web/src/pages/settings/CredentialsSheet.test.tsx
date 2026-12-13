import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CredentialsSheet } from './CredentialsSheet';

const credentials = { loginId: '9876543210', tempPassword: 'Tq7-Lmn2-Xk' };

function setup() {
  const onClose = vi.fn();
  render(
    <CredentialsSheet
      name="Asha Rao"
      credentials={credentials}
      instituteName="Iqra Academy"
      reset={false}
      onClose={onClose}
    />,
  );
  return { onClose, user: userEvent.setup() };
}

afterEach(() => vi.restoreAllMocks());

describe('CredentialsSheet', () => {
  it('shows the login and password with a once-only warning', () => {
    setup();
    expect(screen.getByText('9876543210')).toBeInTheDocument();
    expect(screen.getByText('Tq7-Lmn2-Xk')).toBeInTheDocument();
    expect(screen.getByText(/shown only once/i)).toBeInTheDocument();
  });

  it('copies the login details, after which closing needs no confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { onClose, user } = setup();
    await user.click(screen.getByRole('button', { name: /copy details/i }));
    expect(await navigator.clipboard.readText()).toBe(
      'Login ID: 9876543210\nTemporary password: Tq7-Lmn2-Xk',
    );
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('opens WhatsApp to the staff member’s own number with the credentials in the text', () => {
    setup();
    const href = screen.getByRole('link', { name: /whatsapp/i }).getAttribute('href') ?? '';
    expect(href).toContain('https://wa.me/919876543210?text=');
    expect(decodeURIComponent(href)).toContain('Temporary password: Tq7-Lmn2-Xk');
  });

  it('asks before closing a password that was never copied or shared', async () => {
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const { onClose, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
