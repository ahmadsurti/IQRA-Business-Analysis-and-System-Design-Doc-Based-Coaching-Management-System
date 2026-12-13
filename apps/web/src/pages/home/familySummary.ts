import type { FeeSummary, StudentAttendance } from '@iqra/shared';
import { formatDate, formatINR, periodLabel } from '@iqra/shared';
import { pluralize } from '@/lib/format';

export interface FeeHeadline {
  tone: 'good' | 'bad' | 'neutral';
  headline: string;
  detail: string | null;
  /** True when the account is square: Home stamps it PAID. */
  settled: boolean;
}

/** One calm sentence about the child's fees, in the words the product promises: paid through, due since, advance. */
export function feeHeadline(s: FeeSummary, hasPlan: boolean): FeeHeadline {
  if (s.outstanding > 0) {
    const detail = [
      s.oldestOverdueOn ? `Since ${formatDate(s.oldestOverdueOn)}` : null,
      s.overdueMonths > 0 ? `${pluralize(s.overdueMonths, 'month')} overdue` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      tone: 'bad',
      headline: `${formatINR(s.outstanding)} due`,
      detail: detail || null,
      settled: false,
    };
  }
  const next = s.nextDue
    ? `Next: ${s.nextDue.label}, ${formatINR(s.nextDue.remaining)} due ${formatDate(s.nextDue.dueOn)}`
    : null;
  if (s.paidThrough) {
    return {
      tone: 'good',
      headline: `Paid through ${periodLabel(s.paidThrough)}`,
      detail: s.advance > 0 ? `${formatINR(s.advance)} paid in advance` : next,
      settled: true,
    };
  }
  return {
    tone: 'neutral',
    headline: hasPlan ? 'Nothing due yet' : 'No fees set up yet',
    detail: next,
    settled: false,
  };
}

/** "18 present · 2 absent · 1 late". Zero counts are left out, excused days are not counted against anyone. */
export function attendanceLine({ P, A, L }: StudentAttendance['totals']): string {
  return [P > 0 ? `${P} present` : null, A > 0 ? `${A} absent` : null, L > 0 ? `${L} late` : null]
    .filter(Boolean)
    .join(' · ');
}

/** 92 -> "92%", 91.67 -> "91.7%". Percentages from the server can carry a decimal. */
export const formatPercent = (p: number): string => `${Math.round(p * 10) / 10}%`;
