import type { Credentials, StudentDetail } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { KeyRound, UserCheck, UserX } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { guardianOf } from '@/pages/fees/guardian';
import { Button, Card, ConfirmDialog, SectionTitle, useToast } from '@/ui';
import { CredentialsSheet } from './CredentialsSheet';
import { refreshPeople } from './queries';

type Pending = 'reset' | 'status' | null;

/** Owner only: the family login and whether the student is active. */
export function AccountCard({ student }: { student: StudentDetail }) {
  const { institute } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  // Held only until the sheet is closed; never in the query cache.
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const active = student.status === 'active';
  const param = { id: student.id };

  const resetPassword = async () => {
    setBusy(true);
    try {
      const res = await unwrap(api.students[':id']['reset-password'].$post({ param }));
      setCredentials(res.credentials);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const changeStatus = async () => {
    setBusy(true);
    try {
      await unwrap(
        api.students[':id'].$patch({
          param,
          json: { status: active ? 'inactive' : 'active' },
        }),
      );
      toast.success(
        active ? `${student.name} is now inactive.` : `${student.name} is active again.`,
      );
      void refreshPeople(qc);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  return (
    <Card>
      <SectionTitle>Login &amp; status</SectionTitle>
      <div className="space-y-4">
        <div>
          <p className="text-sm text-ink-soft">
            Parent and student share one login. The ID is the admission number{' '}
            <strong className="num text-navy-900">{student.loginId ?? student.admissionNo}</strong>.
          </p>
          <Button variant="secondary" className="mt-2" onClick={() => setPending('reset')}>
            <KeyRound size={18} aria-hidden /> Reset password
          </Button>
        </div>
        <div className="border-t border-line pt-4">
          <p className="text-sm text-ink-soft">
            {active
              ? 'Mark the student inactive when they leave the institute. Nothing is deleted.'
              : 'This student is inactive. Reactivate them if they have come back.'}
          </p>
          <Button
            variant={active ? 'soft-danger' : 'secondary'}
            className="mt-2"
            onClick={() => setPending('status')}
          >
            {active ? <UserX size={18} aria-hidden /> : <UserCheck size={18} aria-hidden />}
            {active ? 'Deactivate student' : 'Reactivate student'}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={pending === 'reset'}
        onClose={() => setPending(null)}
        onConfirm={() => void resetPassword()}
        loading={busy}
        title="Reset the family's password?"
        confirmLabel="Reset password"
        message="A new temporary password is made and the old one stops working. The family is signed out everywhere and must choose a new password. You will see the new one once."
      />
      <ConfirmDialog
        open={pending === 'status'}
        onClose={() => setPending(null)}
        onConfirm={() => void changeStatus()}
        loading={busy}
        tone={active ? 'danger' : 'primary'}
        title={active ? `Deactivate ${student.name}?` : `Reactivate ${student.name}?`}
        confirmLabel={active ? 'Deactivate' : 'Reactivate'}
        message={
          active ? (
            <>
              They will no longer appear on attendance and exam lists, and the student list hides
              them unless you filter by Inactive. Their profile, results and family login are kept.
              <strong className="mt-2 block text-navy-900">
                Fees already scheduled stay on their ledger until you change or void them on the
                Fees tab.
              </strong>
            </>
          ) : (
            'They will appear on attendance and exam lists again for the batches they are still in.'
          )
        }
      />
      {credentials ? (
        <CredentialsSheet
          student={student.name}
          credentials={credentials}
          phone={guardianOf(student).phone}
          instituteName={institute.name}
          reset
          onClose={() => setCredentials(null)}
        />
      ) : null}
    </Card>
  );
}
