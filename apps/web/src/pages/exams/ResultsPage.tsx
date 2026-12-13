import { Phone, UserRound } from 'lucide-react';
import { useActiveStudent, useSession } from '@/lib/auth';
import { EmptyState, PageHeader } from '@/ui';
import { StudentResultsPanel } from './StudentResultsPanel';

/** /results for a family login: the selected child's published exams, newest first. */
export default function ResultsPage() {
  const { active } = useActiveStudent();
  const { institute } = useSession();

  if (!active) {
    return (
      <>
        <PageHeader title="Results" highlight="Results" />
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
      <PageHeader
        title="Results"
        highlight="Results"
        subtitle={[active.name, ...active.batches.map((b) => b.name)].join(' · ')}
      />
      <StudentResultsPanel key={active.id} studentId={active.id} />
    </>
  );
}
