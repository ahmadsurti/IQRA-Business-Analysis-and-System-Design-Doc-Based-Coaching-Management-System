import type { Credentials, StudentDetail } from '@iqra/shared';
import { CheckCircle2, Plus, UserRound } from 'lucide-react';
import { useSession } from '@/lib/auth';
import { guardianOf } from '@/pages/fees/guardian';
import { Button, ButtonLink } from '@/ui';
import { CredentialsSheet } from './CredentialsSheet';

/** What the owner sees after admitting a student: the login sheet (once), then where to go next. */
export function StudentAdmitted({
  student,
  credentials,
  onCredentialsClosed,
  onAddAnother,
}: {
  student: StudentDetail;
  credentials: Credentials | null;
  onCredentialsClosed: () => void;
  onAddAnother: () => void;
}) {
  const { institute } = useSession();
  return (
    <>
      {credentials ? (
        <CredentialsSheet
          student={student.name}
          credentials={credentials}
          phone={guardianOf(student).phone}
          instituteName={institute.name}
          reset={false}
          onClose={onCredentialsClosed}
        />
      ) : null}
      <div className="rise ruled mx-auto max-w-xl rounded-(--radius-card) border border-line p-6 pl-12 shadow-(--shadow-card) sm:p-8 sm:pl-16">
        <CheckCircle2 className="text-leaf-600" size={30} aria-hidden />
        <h2 className="mt-2 font-display text-3xl font-black text-navy-900">
          {student.name} is <span className="highlight">in</span>
        </h2>
        <p className="mt-1 text-ink-soft">
          Admission no. <strong className="num text-navy-900">{student.admissionNo}</strong>
          {student.batches.length > 0 ? ` · ${student.batches.map((b) => b.name).join(', ')}` : ''}
        </p>
        <p className="mt-3 text-sm text-ink-soft">
          The login details were shown once. If they were missed, reset the password from the
          student's page.
        </p>
        <div className="mt-6 grid gap-2 sm:flex sm:flex-wrap">
          <Button size="lg" onClick={onAddAnother}>
            <Plus size={18} aria-hidden /> Add another
          </Button>
          <ButtonLink to={`/students/${student.id}`} variant="secondary" size="lg">
            <UserRound size={18} aria-hidden /> Open profile
          </ButtonLink>
        </div>
      </div>
    </>
  );
}
