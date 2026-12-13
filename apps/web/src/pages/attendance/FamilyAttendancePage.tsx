import { Phone, UserRound } from 'lucide-react';
import { useActiveStudent, useSession } from '@/lib/auth';
import { EmptyState, PageHeader } from '@/ui';
import { StudentAttendancePanel } from './StudentAttendancePanel';

/** /attendance for a family login: the selected child's month, in plain pictures a parent can read at a glance. */
export default function FamilyAttendancePage() {
  const { active } = useActiveStudent();
  const { institute } = useSession();

  if (!active) {
    return (
      <>
        <PageHeader title="Attendance" highlight="Attendance" />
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
        title="Attendance"
        highlight="Attendance"
        subtitle={[active.name, ...active.batches.map((b) => b.name)].join(' · ')}
      />
      <StudentAttendancePanel studentId={active.id} />
    </>
  );
}
