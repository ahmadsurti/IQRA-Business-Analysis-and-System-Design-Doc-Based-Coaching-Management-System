import type { RosterEntry } from '@iqra/shared';
import { MessageCircle } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router';
import { useSession } from '@/lib/auth';
import { formatPhone } from '@/lib/format';
import { waLink, waMessages } from '@/lib/whatsapp';
import { Avatar, Badge, ExternalLink } from '@/ui';
import { stagger } from './stagger';

/**
 * Students the server has saved as absent. IQRA only prepares the message; the person taps Send in WhatsApp.
 * Built from saved data, so nobody is messaged about an absence that was only tapped and never saved.
 */
export function AbsenteesPanel({
  absentees,
  batchName,
  date,
}: {
  absentees: RosterEntry[];
  batchName: string;
  date: string;
}) {
  const { institute } = useSession();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-8">
      <div className="flex items-center gap-2">
        <h2 id={titleId} className="font-display text-xl font-bold text-navy-900">
          Absentees
        </h2>
        <Badge tone="bad">{absentees.length}</Badge>
      </div>
      <p className="mt-1 mb-3 text-[0.88rem] text-ink-soft">
        Tap WhatsApp to open a ready-made message to the parent. You press Send.
      </p>
      <ul className="card divide-line">
        {absentees.map((s, i) => (
          <li key={s.studentId} className="rise flex items-center gap-3 p-3" style={stagger(i)}>
            <Avatar name={s.name} />
            <div className="min-w-0 flex-1">
              <Link
                to={`/students/${s.studentId}?tab=attendance`}
                className="inline-block py-0.5 font-bold text-navy-900 hover:underline"
              >
                {s.name}
              </Link>
              <p className="text-[0.78rem] text-ink-soft">
                {s.contactName ? `${s.contactName} · ` : ''}
                {s.contactPhone ? formatPhone(s.contactPhone) : 'No phone number saved'}
              </p>
            </div>
            <ExternalLink
              variant="whatsapp"
              className="shrink-0"
              aria-label={`Message ${s.name}'s parent on WhatsApp`}
              href={waLink(
                s.contactPhone,
                waMessages.absent({
                  parent: s.contactName,
                  student: s.name,
                  date,
                  batch: batchName,
                  institute: institute.name,
                }),
              )}
            >
              <MessageCircle size={18} aria-hidden /> WhatsApp
            </ExternalLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
