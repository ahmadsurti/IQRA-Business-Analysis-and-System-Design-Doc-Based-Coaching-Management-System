import type { RosterEntry } from '@iqra/shared';
import { CircleDashed } from 'lucide-react';
import { cn } from '@/lib/format';
import { Avatar, Badge } from '@/ui';
import { stagger } from './stagger';
import { STATUS } from './statusMeta';
import type { Mark } from './takeState';

export function StatusBadge({ status, className }: { status: Mark; className?: string }) {
  if (!status) {
    return (
      <Badge className={className}>
        <CircleDashed size={13} aria-hidden /> Not marked
      </Badge>
    );
  }
  const { label, icon: Icon, tone } = STATUS[status];
  return (
    <Badge tone={tone} className={className}>
      <Icon size={13} strokeWidth={3} aria-hidden /> {label}
    </Badge>
  );
}

/** Colour AND glyph AND word: any one of them is enough to read the state. */
function Choice({
  status,
  pressed,
  onPick,
}: {
  status: 'P' | 'A';
  pressed: boolean;
  onPick: () => void;
}) {
  const { label, icon: Icon } = STATUS[status];
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPick}
      className={cn(
        'flex min-h-[3.25rem] min-w-[3.75rem] flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 text-[0.75rem] font-extrabold leading-none transition duration-150 active:scale-95',
        pressed
          ? status === 'P'
            ? 'border-leaf-600 bg-leaf-600 text-white'
            : 'border-pen-600 bg-pen-600 text-white'
          : 'border-line-strong bg-white text-ink-soft hover:bg-navy-50',
      )}
    >
      <Icon size={20} strokeWidth={3} aria-hidden />
      {label}
    </button>
  );
}

export function RosterRow({
  entry,
  mark,
  editable,
  index,
  onPick,
}: {
  entry: RosterEntry;
  mark: Mark;
  editable: boolean;
  index: number;
  onPick: (status: 'P' | 'A') => void;
}) {
  return (
    <li
      className={cn(
        'card rise flex min-h-16 items-center gap-3 border-l-4 py-2 pr-2.5 pl-3 transition-colors duration-150',
        mark === 'P' && 'border-l-leaf-500 bg-leaf-50',
        mark === 'A' && 'border-l-pen-500 bg-pen-50',
        mark !== 'P' && mark !== 'A' && 'border-l-line-strong',
      )}
      style={stagger(index)}
    >
      <Avatar name={entry.name} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-[0.95rem] font-bold leading-snug text-navy-900">
          {entry.name}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] font-semibold text-ink-faint">
          {entry.admissionNo}
          {/* Late and Excused can only come from earlier saves; the two buttons stay un-pressed until someone chooses. */}
          {editable && (mark === 'L' || mark === 'E') ? <StatusBadge status={mark} /> : null}
        </p>
      </div>
      {editable ? (
        <fieldset className="flex shrink-0 gap-1.5">
          <legend className="sr-only">Attendance for {entry.name}</legend>
          <Choice status="P" pressed={mark === 'P'} onPick={() => onPick('P')} />
          <Choice status="A" pressed={mark === 'A'} onPick={() => onPick('A')} />
        </fieldset>
      ) : (
        <StatusBadge status={mark} className="shrink-0 px-3 py-2 text-[0.8rem]" />
      )}
    </li>
  );
}
