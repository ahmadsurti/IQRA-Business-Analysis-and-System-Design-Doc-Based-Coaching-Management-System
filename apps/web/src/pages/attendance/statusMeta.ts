import type { AttendanceStatus } from '@iqra/shared';
import { CalendarOff, Check, Clock, type LucideIcon, X } from 'lucide-react';
import type { BadgeTone } from '@/ui';

/** One place for how each status looks, so colour, glyph and wording never drift apart between screens. */
export const STATUS: Record<
  AttendanceStatus,
  { label: string; icon: LucideIcon; tone: BadgeTone; cell: string }
> = {
  P: {
    label: 'Present',
    icon: Check,
    tone: 'good',
    cell: 'border-leaf-500/30 bg-leaf-100 text-leaf-700',
  },
  A: { label: 'Absent', icon: X, tone: 'bad', cell: 'border-pen-500/50 bg-pen-100 text-pen-700' },
  L: {
    label: 'Late',
    icon: Clock,
    tone: 'warn',
    cell: 'border-marigold-500/40 bg-marigold-100 text-marigold-700',
  },
  E: {
    label: 'Excused',
    icon: CalendarOff,
    tone: 'info',
    cell: 'border-navy-200 bg-navy-50 text-navy-700',
  },
};
