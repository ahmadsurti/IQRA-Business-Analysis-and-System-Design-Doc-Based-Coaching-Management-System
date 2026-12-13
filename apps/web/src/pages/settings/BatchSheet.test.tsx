import type { Batch } from '@iqra/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchSheet } from './BatchSheet';

const { post, patch } = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn() }));
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { batches: { $post: post, ':id': { $patch: patch } } },
}));

const reply = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: async () => body });

const year = { id: 'y1', label: '2026-27' };
const existing: Batch = {
  id: 'b1',
  academicYearId: 'y1',
  academicYearLabel: '2026-27',
  name: 'Std 10',
  monthlyFee: 150000,
  active: true,
  studentCount: 12,
};

function renderSheet(batch: Batch | null, onSaved = vi.fn()) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: <BatchSheet year={year} batch={batch} onClose={vi.fn()} onSaved={onSaved} />,
    },
  ]);
  render(<RouterProvider router={router} />);
  return { onSaved, user: userEvent.setup() };
}

beforeEach(() => {
  post.mockReset();
  patch.mockReset();
});

describe('BatchSheet', () => {
  it('creates a batch in the chosen year with the fee in paise and active set', async () => {
    post.mockReturnValue(reply(201, { ...existing, name: 'Std 9 Maths', monthlyFee: 120050 }));
    const { onSaved, user } = renderSheet(null);

    await user.type(screen.getByLabelText(/batch name/i), '  Std 9 Maths ');
    await user.type(screen.getByLabelText(/default monthly fee/i), '1200.5');
    await user.click(screen.getByRole('button', { name: 'Create batch' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith({
      json: { academicYearId: 'y1', name: 'Std 9 Maths', monthlyFee: 120050, active: true },
    });
    expect(onSaved.mock.calls[0]?.[1]).toBe(true);
  });

  it('edits only the name and fee, never the year or the archived flag', async () => {
    patch.mockReturnValue(reply(200, { ...existing, monthlyFee: 180000 }));
    const { onSaved, user } = renderSheet(existing);

    const fee = screen.getByLabelText(/default monthly fee/i);
    expect(fee).toHaveValue('1500');
    await user.clear(fee);
    await user.type(fee, '1800');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith({
      param: { id: 'b1' },
      json: { name: 'Std 10', monthlyFee: 180000 },
    });
    expect(onSaved.mock.calls[0]?.[1]).toBe(false);
  });

  it('accepts a free batch (fee 0)', async () => {
    post.mockReturnValue(reply(201, existing));
    const { onSaved, user } = renderSheet(null);
    await user.type(screen.getByLabelText(/batch name/i), 'Scholarship');
    await user.type(screen.getByLabelText(/default monthly fee/i), '0');
    await user.click(screen.getByRole('button', { name: 'Create batch' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(post.mock.calls[0]?.[0].json.monthlyFee).toBe(0);
  });

  it('does not call the server when the form is empty', async () => {
    const { user } = renderSheet(null);
    await user.click(screen.getByRole('button', { name: 'Create batch' }));
    expect(await screen.findByText('Enter a batch name')).toBeInTheDocument();
    expect(screen.getByText(/enter the monthly fee/i)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('shows the server’s duplicate-name message on the name field', async () => {
    const message = 'A batch named "Std 10" already exists in this academic year';
    post.mockReturnValue(
      reply(409, { error: { code: 'BATCH_EXISTS', message, fields: { name: message } } }),
    );
    const { onSaved, user } = renderSheet(null);
    await user.type(screen.getByLabelText(/batch name/i), 'Std 10');
    await user.type(screen.getByLabelText(/default monthly fee/i), '1500');
    await user.click(screen.getByRole('button', { name: 'Create batch' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
