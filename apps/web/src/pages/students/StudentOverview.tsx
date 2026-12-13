import { formatDate, periodLabel, type StudentDetail } from '@iqra/shared';
import { MessageCircle, Phone } from 'lucide-react';
import { useSession } from '@/lib/auth';
import { formatPhone } from '@/lib/format';
import { waLink } from '@/lib/whatsapp';
import { useStatement } from '@/pages/fees/feeQueries';
import { stagger } from '@/pages/home/stagger';
import { Async, Badge, Button, Card, ExternalLink, Money, SectionTitle, Skeleton } from '@/ui';
import { AccountCard } from './AccountCard';
import { BatchesCard } from './BatchesCard';

function ContactCard({ student: s }: { student: StudentDetail }) {
  const { institute } = useSession();
  const people = [
    {
      who: 'Father',
      name: s.fatherName,
      phone: s.fatherPhone,
      primary: s.primaryContact === 'father',
    },
    {
      who: 'Mother',
      name: s.motherName,
      phone: s.motherPhone,
      primary: s.primaryContact === 'mother',
    },
    { who: 'Alternate number', name: null, phone: s.altPhone, primary: false },
  ]
    .filter((p) => p.name || p.phone)
    .sort((a, b) => Number(b.primary) - Number(a.primary));

  return (
    <Card>
      <SectionTitle>Guardians</SectionTitle>
      {people.length === 0 ? (
        <p className="text-sm text-ink-soft">No guardian details saved.</p>
      ) : (
        <ul className="divide-line">
          {people.map((p) => {
            const label = `${p.name ?? p.who} (${p.who.toLowerCase()})`;
            return (
              <li key={p.who} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="font-bold text-navy-900">{p.name ?? p.who}</p>
                  {p.primary ? <Badge tone="info">Main contact</Badge> : null}
                </div>
                <p className="text-[0.82rem] text-ink-soft">
                  {p.name ? `${p.who} · ` : ''}
                  <span className="num font-semibold">{formatPhone(p.phone)}</span>
                </p>
                {p.phone ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <ExternalLink
                      variant="secondary"
                      href={`tel:+91${p.phone}`}
                      target="_self"
                      aria-label={`Call ${label}`}
                    >
                      <Phone size={18} aria-hidden /> Call
                    </ExternalLink>
                    <ExternalLink
                      variant="whatsapp"
                      href={waLink(
                        p.phone,
                        `Hello${p.name ? ` ${p.name}` : ''}, this is ${institute.name} about ${s.name}.`,
                      )}
                      aria-label={`WhatsApp ${label}`}
                    >
                      <MessageCircle size={18} aria-hidden /> WhatsApp
                    </ExternalLink>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const GENDER = { male: 'Male', female: 'Female', other: 'Other' } as const;

function DetailsCard({ student: s }: { student: StudentDetail }) {
  const rows: [string, string | null][] = [
    ['Joined', formatDate(s.joinedOn)],
    ['Gender', s.gender ? GENDER[s.gender] : null],
    ['Date of birth', s.dob ? formatDate(s.dob) : null],
    ['School', s.school],
    ['Address', s.address],
    ['Private notes', s.notes],
  ];
  return (
    <Card>
      <SectionTitle>Details</SectionTitle>
      <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[0.92rem]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-semibold text-ink-faint">{label}</dt>
            <dd className="whitespace-pre-line break-words text-navy-900">{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Owner only: the headline of the fee plan, with a way into the full statement. */
function FeePlanCard({ studentId, onOpenFees }: { studentId: string; onOpenFees: () => void }) {
  const statement = useStatement(studentId);
  return (
    <Card>
      <SectionTitle
        action={
          <Button variant="secondary" size="sm" onClick={onOpenFees}>
            Open fees
          </Button>
        }
      >
        Fee plan
      </SectionTitle>
      <Async
        query={statement}
        skeleton={
          <div role="status" aria-label="Loading fee plan" className="space-y-2">
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-4 w-48" />
          </div>
        }
      >
        {({ plan, summary }) =>
          !plan ? (
            <p className="text-sm text-ink-soft">No fee plan yet. Set one on the Fees tab.</p>
          ) : (
            <>
              <p className="text-ink-soft">
                <Money paise={plan.monthlyFee} className="text-3xl font-bold text-navy-900" />{' '}
                <span className="text-sm">a month</span>
              </p>
              <p className="mt-1 text-[0.82rem] text-ink-soft">
                {periodLabel(plan.firstPeriod)} to {periodLabel(plan.lastPeriod)} ·{' '}
                {plan.academicYearLabel}
              </p>
              <p className="mt-3 text-sm">
                {summary.outstanding > 0 ? (
                  <Badge tone="bad">
                    <Money paise={summary.outstanding} /> outstanding
                  </Badge>
                ) : summary.advance > 0 ? (
                  <Badge tone="info">
                    <Money paise={summary.advance} /> paid in advance
                  </Badge>
                ) : (
                  <Badge tone="good">Nothing due</Badge>
                )}
                {summary.paidThrough ? (
                  <span className="ml-2 text-ink-soft">
                    Paid through {periodLabel(summary.paidThrough)}
                  </span>
                ) : null}
              </p>
            </>
          )
        }
      </Async>
    </Card>
  );
}

/** The profile's first tab. Staff see everything except money and the owner's actions. */
export function StudentOverview({
  student,
  canWrite,
  showFees,
  onOpenFees,
}: {
  student: StudentDetail;
  canWrite: boolean;
  showFees: boolean;
  onOpenFees: () => void;
}) {
  const cards = [
    <ContactCard key="contact" student={student} />,
    <BatchesCard key="batches" student={student} canWrite={canWrite} />,
    showFees ? <FeePlanCard key="fee" studentId={student.id} onOpenFees={onOpenFees} /> : null,
    <DetailsCard key="details" student={student} />,
    canWrite ? <AccountCard key="account" student={student} /> : null,
  ].filter(Boolean);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {cards.map((card, i) => (
        <div key={(card as { key: string }).key} className="rise" style={stagger(i)}>
          {card}
        </div>
      ))}
    </div>
  );
}
