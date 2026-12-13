import type { AuditEntry } from '@iqra/shared';
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/ui';
import { actorLabel, auditArea, auditRecordLink, auditSentence, isRisky } from './auditText';
import { formatInstant, istClock } from './instant';

/** One log line. The details open natively with <details>, so no state and keyboard support for free. */
export function AuditRow({ entry }: { entry: AuditEntry }) {
  const area = auditArea(entry.action);
  const link = auditRecordLink(entry.entity, entry.entityId);
  return (
    <li>
      <details className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 px-4 py-3 transition duration-150 hover:bg-navy-50 [&::-webkit-details-marker]:hidden">
          <span className="num w-[4.25rem] shrink-0 pt-0.5 text-[0.82rem] font-bold text-ink-faint">
            {istClock(entry.at)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.95rem] font-semibold text-navy-900">
              {auditSentence(entry)}
            </span>
            <Badge tone={isRisky(entry.action) ? 'bad' : 'neutral'} className="mt-1.5">
              {area.label}
            </Badge>
          </span>
          <ChevronDown
            size={18}
            className="mt-1 shrink-0 text-ink-faint transition duration-150 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="border-t border-line bg-paper px-4 py-3 text-[0.85rem]">
          <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[6rem_1fr]">
            <dt className="font-bold text-ink-faint">When</dt>
            <dd className="text-ink">{formatInstant(entry.at)} (IST)</dd>
            <dt className="font-bold text-ink-faint">Who</dt>
            <dd className="text-ink">{actorLabel(entry)}</dd>
            <dt className="font-bold text-ink-faint">Action</dt>
            <dd className="break-all font-mono text-[0.8rem] text-ink">{entry.action}</dd>
            <dt className="font-bold text-ink-faint">Record</dt>
            <dd className="break-all text-ink">
              {entry.entity}
              {entry.entityId ? (
                <span className="font-mono text-[0.8rem] text-ink-soft"> · {entry.entityId}</span>
              ) : null}
            </dd>
          </dl>
          {link ? (
            <Link
              to={link.to}
              className="mt-2 inline-flex min-h-11 items-center rounded-lg font-bold text-navy-700 underline underline-offset-2 hover:text-navy-900"
            >
              {link.label}
            </Link>
          ) : null}
        </div>
      </details>
    </li>
  );
}
