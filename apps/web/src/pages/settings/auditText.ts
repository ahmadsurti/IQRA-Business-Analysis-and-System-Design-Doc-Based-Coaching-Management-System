import type { AuditEntry } from '@iqra/shared';
import { istDate } from './instant';

type Entry = Pick<AuditEntry, 'actorName' | 'action' | 'summary'>;

export const SYSTEM_ACTOR = 'System';
export const actorLabel = (e: Pick<AuditEntry, 'actorName'>): string => e.actorName ?? SYSTEM_ACTOR;

// Summaries are written by the server, one line each ("Voided receipt RCPT-00123 (...): duplicate").
const VERB_FIRST =
  /^(Created|Recorded|Voided|Added|Reset|Changed|Updated|Deleted|Published|Marked|Posted|Imported|Removed|Withdrew|Enrolled|Saved|Sent)\b/;
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** "Priya voided receipt RCPT-00123 (₹1,500) of Asha (IQ0042): duplicate". Works for actions it has never seen. */
export function auditSentence(e: Entry): string {
  const who = actorLabel(e);
  // Sign-in events are written about the actor already ("Priya changed their password").
  if (e.action.startsWith('auth.') && e.actorName && e.summary.startsWith(`${e.actorName} `)) {
    return e.summary;
  }
  if (VERB_FIRST.test(e.summary)) return `${who} ${lowerFirst(e.summary)}`;
  return `${who} — ${e.summary}`;
}

// ---- areas: the "what kind of thing" filter and badge, taken from the action's namespace ----
export const AUDIT_AREAS = [
  { id: 'money', label: 'Fees & payments', namespaces: ['payment', 'fee'] },
  { id: 'students', label: 'Students', namespaces: ['student', 'enrollment'] },
  { id: 'attendance', label: 'Attendance', namespaces: ['attendance'] },
  { id: 'exams', label: 'Exams & marks', namespaces: ['exam', 'marks'] },
  { id: 'notices', label: 'Notices', namespaces: ['notice'] },
  { id: 'settings', label: 'Settings', namespaces: ['institute', 'batch', 'academic_year'] },
  { id: 'logins', label: 'Logins & passwords', namespaces: ['user', 'auth'] },
  { id: 'other', label: 'Other', namespaces: [] },
] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];

const OTHER = AUDIT_AREAS[AUDIT_AREAS.length - 1] as AuditArea;

export function auditArea(action: string): AuditArea {
  const namespace = action.split('.')[0] ?? '';
  return AUDIT_AREAS.find((a) => (a.namespaces as readonly string[]).includes(namespace)) ?? OTHER;
}

/** Actions that undo or override something get the red-pen badge (the area label still carries the meaning). */
export const isRisky = (action: string): boolean => /void|delete|overrid/.test(action);

/** Where the owner can look at the record an entry is about, when such a screen exists. */
export function auditRecordLink(
  entity: string,
  entityId: string | null,
): { to: string; label: string } | null {
  switch (entity) {
    case 'payment':
      return entityId ? { to: `/payments/${entityId}`, label: 'Open receipt' } : null;
    case 'student':
      return entityId ? { to: `/students/${entityId}`, label: 'Open student' } : null;
    case 'exam':
      return entityId ? { to: `/exams/${entityId}`, label: 'Open exam' } : null;
    case 'batch':
    case 'academic_year':
      return { to: '/settings/batches', label: 'Open batches & years' };
    case 'institute':
      return { to: '/settings/institute', label: 'Open institute details' };
    default:
      return null;
  }
}

// ---- filters (the server pages by time only, so these narrow what has been loaded) ----
export interface AuditFilters {
  area: AuditArea['id'] | '';
  actor: string;
  from: string;
  to: string;
}
export const NO_FILTERS: AuditFilters = { area: '', actor: '', from: '', to: '' };
export const isFiltering = (f: AuditFilters): boolean => Object.values(f).some(Boolean);

export function filterAudit(entries: AuditEntry[], f: AuditFilters): AuditEntry[] {
  return entries.filter((e) => {
    if (f.area && auditArea(e.action).id !== f.area) return false;
    if (f.actor && actorLabel(e) !== f.actor) return false;
    const day = istDate(e.at);
    return (!f.from || day >= f.from) && (!f.to || day <= f.to);
  });
}
