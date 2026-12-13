import { Phone, UserRound } from 'lucide-react';
import { useActiveStudent, useSession } from '@/lib/auth';
import { EmptyState, PageHeader } from '@/ui';
import { AttendanceCard, FeesCard, ResultCard } from './FamilyCards';
import { firstName, greeting } from './greeting';
import { LatestNotices } from './LatestNotices';
import { InstallNudge, PushNudge } from './Nudges';

/** Family Home: how the selected child is doing, in three cards, then what the institute announced. */
export function FamilyHome() {
  const { active } = useActiveStudent();
  const { institute } = useSession();
  const greet = greeting();
  const header = (subtitle: string) => (
    <PageHeader title={greet} highlight={greet.split(' ').pop()} subtitle={subtitle} />
  );

  if (!active) {
    return (
      <>
        {header(`Welcome to ${institute.name}.`)}
        <EmptyState
          icon={<UserRound size={26} />}
          title="No student linked yet"
          message="This login is not connected to a student. Please ask the institute office to link it."
          action={
            institute.phone ? (
              <a className="btn btn-primary" href={`tel:${institute.phone}`}>
                <Phone size={18} aria-hidden /> Call the office
              </a>
            ) : undefined
          }
        />
      </>
    );
  }

  return (
    <>
      {header(`Here is how ${firstName(active.name)} is doing.`)}
      <div className="mb-6 space-y-3 empty:hidden">
        <InstallNudge />
        <PushNudge />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <FeesCard studentId={active.id} />
        <AttendanceCard studentId={active.id} />
        <ResultCard studentId={active.id} className="sm:col-span-2 lg:col-span-1" />
      </div>
      <div className="mt-8">
        <LatestNotices canPost={false} />
      </div>
    </>
  );
}
