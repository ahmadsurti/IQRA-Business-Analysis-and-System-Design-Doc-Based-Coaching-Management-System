import type { InstituteInfo, StudentSummary } from '@iqra/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/ui';
import FamilyFeesPage from './FamilyFeesPage';

const state = vi.hoisted(() => ({
  active: null as StudentSummary | null,
  institute: {} as InstituteInfo,
}));
vi.mock('@/lib/auth', () => ({
  useSession: () => ({ institute: state.institute }),
  useActiveStudent: () => ({ active: state.active, students: [], setActiveId: () => {} }),
}));
vi.mock('./StudentFeesPanel', () => ({
  StudentFeesPanel: ({ studentId }: { studentId: string }) => <p>Fees panel for {studentId}</p>,
}));

const child: StudentSummary = {
  id: 's1',
  admissionNo: 'IQ0007',
  name: 'Aarav Shah',
  status: 'active',
  batches: [],
};

beforeEach(() => {
  state.active = child;
  state.institute = {
    name: 'IQRA Coaching',
    tagline: null,
    phone: '9876543210',
    address: null,
    receiptPrefix: 'IQ',
    admissionPrefix: 'IQ',
    feeDueDay: 5,
    upiId: 'iqra@upi',
  };
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <FamilyFeesPage />
      </ToastProvider>
    </MemoryRouter>,
  );

describe('FamilyFeesPage', () => {
  it('shows the selected child and lets the family copy the UPI ID', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText('Fees panel for s1')).toBeInTheDocument();
    expect(screen.getByText('Fee account for Aarav Shah')).toBeInTheDocument();
    expect(screen.getByText('iqra@upi')).toBeInTheDocument();
    expect(screen.getByText(/tell the office/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Copy/ }));
    expect(await navigator.clipboard.readText()).toBe('iqra@upi');
    expect(screen.getByText('UPI ID copied.')).toBeInTheDocument();
  });

  it('points to the office phone when there is no UPI ID', () => {
    state.institute = { ...state.institute, upiId: null };
    renderPage();
    expect(screen.queryByRole('button', { name: /Copy/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Please pay at the institute office/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call 9876543210/ })).toHaveAttribute(
      'href',
      'tel:9876543210',
    );
  });

  it('handles a login with no linked student', () => {
    state.active = null;
    renderPage();
    expect(screen.getByText('No student linked yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call the office/ })).toBeInTheDocument();
    expect(screen.queryByText(/Fees panel/)).not.toBeInTheDocument();
  });
});
