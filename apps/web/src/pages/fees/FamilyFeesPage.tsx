import { Copy, Phone, UserRound } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useActiveStudent, useSession } from '@/lib/auth';
import { Button, Card, EmptyState, PageHeader, useToast } from '@/ui';
import { StudentFeesPanel } from './StudentFeesPanel';

/** There is no payment gateway: families pay the centre directly, then the office records it. */
function HowToPay() {
  const { institute } = useSession();
  const toast = useToast();
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('UPI ID copied.');
    } catch {
      toast.error('Could not copy. Please select the UPI ID and copy it.');
    }
  };
  return (
    <Card className="rise" style={{ '--i': 3 } as CSSProperties}>
      <h2 className="font-display text-xl font-bold text-navy-900">How to pay</h2>
      {institute.upiId ? (
        <div className="mt-3">
          <p className="text-[0.9rem] text-ink-soft">Pay by UPI to {institute.name}:</p>
          <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-paper-deep py-2 pl-4 pr-2">
            <span className="num select-all break-all text-lg font-bold text-navy-900">
              {institute.upiId}
            </span>
            <Button
              variant="secondary"
              className="shrink-0"
              onClick={() => void copy(institute.upiId as string)}
            >
              <Copy size={16} aria-hidden /> Copy
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-[0.95rem] text-ink-soft">
          Please pay at the institute office
          {institute.phone ? ', or call us to ask how to pay.' : '. Ask the office how to pay.'}
        </p>
      )}
      <p className="mt-3 text-[0.9rem] text-ink-soft">
        After you pay, tell the office so they can record it. Your receipt then appears here.
      </p>
      {institute.phone ? (
        <a className="btn btn-secondary mt-4" href={`tel:${institute.phone}`}>
          <Phone size={18} aria-hidden /> Call {institute.phone}
        </a>
      ) : null}
    </Card>
  );
}

/** /fees for a family login: the selected child's account and how to pay. */
export default function FamilyFeesPage() {
  const { active } = useActiveStudent();
  const { institute } = useSession();

  if (!active) {
    return (
      <>
        <PageHeader title="Fees" highlight="Fees" />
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
      <PageHeader title="Fees" highlight="Fees" subtitle={`Fee account for ${active.name}`} />
      <div className="space-y-6">
        <StudentFeesPanel studentId={active.id} />
        <HowToPay />
      </div>
    </>
  );
}
