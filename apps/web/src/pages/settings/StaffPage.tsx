import type { Credentials, UserListItem } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, UserCheck, UserRoundPlus, UserX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { formatPhone } from '@/lib/format';
import {
  Async,
  Avatar,
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  PageHeader,
  SkeletonList,
  useToast,
} from '@/ui';
import { AddStaffSheet } from './AddStaffSheet';
import { ConfirmAction } from './ConfirmAction';
import { CredentialsSheet } from './CredentialsSheet';
import { formatInstant } from './instant';
import { useStaff } from './queries';
import { stagger } from './stagger';

type Pending = { kind: 'reset' | 'deactivate' | 'reactivate'; user: UserListItem };
interface Issued {
  name: string;
  credentials: Credentials;
  reset: boolean;
}

export default function StaffPage() {
  const { user: me, institute } = useSession();
  const staff = useStaff();
  const qc = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ['settings'] });

  const confirm = async ({ kind, user }: Pending) => {
    if (kind === 'reset') {
      const { credentials } = await unwrap(
        api.users[':id']['reset-password'].$post({ param: { id: user.id } }),
      );
      setPending(null);
      setIssued({ name: user.name, credentials, reset: true });
      return;
    }
    await unwrap(
      api.users[':id'].$patch({ param: { id: user.id }, json: { active: kind === 'reactivate' } }),
    );
    await refresh();
    setPending(null);
    toast.success(
      kind === 'reactivate'
        ? `${user.name} can sign in again.`
        : `${user.name} has been deactivated.`,
    );
  };

  const addButton = (
    <Button variant="accent" onClick={() => setAdding(true)}>
      <Plus size={18} aria-hidden /> Add staff
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Staff & logins"
        highlight="logins"
        crumbs={[{ label: 'Settings', to: '/settings' }]}
        subtitle="People who can sign in to run the centre."
        actions={addButton}
      />
      <p className="mb-5 max-w-2xl rounded-xl bg-navy-50 px-4 py-3 text-[0.9rem] text-ink-soft">
        Parent and student logins are not listed here. They are created with each student, so manage
        or reset them from the student’s profile in{' '}
        <Link to="/students" className="font-bold text-navy-700 underline underline-offset-2">
          Students
        </Link>
        .
      </p>

      <Async query={staff} skeleton={<SkeletonList rows={3} />}>
        {(users) => (
          <>
            <ul className="space-y-3">
              {users.map((u, i) => {
                const isMe = u.id === me.id;
                return (
                  <li key={u.id} className="card card-pad rise" style={stagger(i)}>
                    <div className="flex items-start gap-3">
                      <Avatar name={u.name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-display text-lg font-bold text-navy-900">
                            {u.name}
                          </p>
                          {isMe ? <Badge tone="info">You</Badge> : null}
                          <Badge tone={u.role === 'owner' ? 'warn' : 'neutral'}>
                            {u.role === 'owner' ? 'Owner' : 'Staff'}
                          </Badge>
                          <Badge tone={u.active ? 'good' : 'bad'}>
                            {u.active ? 'Active' : 'Deactivated'}
                          </Badge>
                        </div>
                        <p className="mt-1 text-sm text-ink-soft">
                          Login ID{' '}
                          <span className="num font-bold text-navy-900">
                            {formatPhone(u.loginId)}
                          </span>
                        </p>
                        <p className="text-[0.82rem] text-ink-faint">
                          {u.lastLoginAt
                            ? `Last signed in ${formatInstant(u.lastLoginAt)}`
                            : 'Has not signed in yet'}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {isMe ? (
                        <ButtonLink to="/account" variant="secondary">
                          <KeyRound size={18} aria-hidden /> Change my password
                        </ButtonLink>
                      ) : (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => setPending({ kind: 'reset', user: u })}
                          >
                            <KeyRound size={18} aria-hidden /> Reset password
                          </Button>
                          {u.active ? (
                            <Button
                              variant="soft-danger"
                              onClick={() => setPending({ kind: 'deactivate', user: u })}
                            >
                              <UserX size={18} aria-hidden /> Deactivate
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              onClick={() => setPending({ kind: 'reactivate', user: u })}
                            >
                              <UserCheck size={18} aria-hidden /> Reactivate
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {users.every((u) => u.role === 'owner') ? (
              <div className="mt-5">
                <EmptyState
                  icon={<UserRoundPlus size={28} />}
                  title="No staff logins yet"
                  message="Add the person who takes attendance or enters marks, and they get their own login."
                  action={addButton}
                />
              </div>
            ) : null}
          </>
        )}
      </Async>

      {adding ? (
        <AddStaffSheet
          onClose={() => setAdding(false)}
          onCreated={async ({ user, credentials }) => {
            // No toast: the credentials sheet is the confirmation, and a toast would sit over its buttons.
            setAdding(false);
            setIssued({ name: user.name, credentials, reset: false });
            await refresh();
          }}
        />
      ) : null}
      {pending ? (
        <ConfirmAction
          {...copyFor(pending)}
          onClose={() => setPending(null)}
          onConfirm={() => confirm(pending)}
        />
      ) : null}
      {issued ? (
        <CredentialsSheet
          {...issued}
          instituteName={institute.name}
          onClose={() => setIssued(null)}
        />
      ) : null}
    </>
  );
}

function copyFor({ kind, user }: Pending) {
  switch (kind) {
    case 'reset':
      return {
        title: `Reset ${user.name}’s password?`,
        message:
          'Their current password stops working and they are signed out everywhere. You will get a new temporary password to give them, and they choose their own at next sign-in.',
        confirmLabel: 'Reset password',
        tone: 'primary' as const,
      };
    case 'deactivate':
      return {
        title: `Deactivate ${user.name}?`,
        message:
          'They are signed out straight away and cannot sign in until you reactivate them. Their name stays on everything they did.',
        confirmLabel: 'Deactivate',
        tone: 'danger' as const,
      };
    case 'reactivate':
      return {
        title: `Reactivate ${user.name}?`,
        message:
          'They can sign in again with their current password. If they have forgotten it, reset it afterwards.',
        confirmLabel: 'Reactivate',
        tone: 'primary' as const,
      };
  }
}
