import { Check } from 'lucide-react';
import { cn } from '@/lib/format';

export const IMPORT_STEPS = [
  { label: 'File', title: 'Choose your file' },
  { label: 'Columns', title: 'Match the columns' },
  { label: 'Check', title: 'Check the rows' },
  { label: 'Logins', title: 'Save the logins' },
] as const;

/** Where the owner is in the four-step import. Not clickable: each step has its own Back button. */
export function ImportStepper({ step }: { step: 1 | 2 | 3 | 4 }) {
  return (
    <ol className="mb-6 flex items-start" aria-label="Import progress">
      {IMPORT_STEPS.map((s, i) => {
        const n = i + 1;
        const done = n < step;
        const current = n === step;
        return (
          <li
            key={s.label}
            aria-current={current ? 'step' : undefined}
            className="relative flex flex-1 flex-col items-center gap-1.5 text-center"
          >
            {i > 0 ? (
              <span
                aria-hidden
                className={cn(
                  'absolute right-1/2 top-[1.05rem] h-0.5 w-full',
                  n <= step ? 'bg-navy-800' : 'bg-line-strong',
                )}
              />
            ) : null}
            <span
              className={cn(
                'num relative z-10 grid size-9 place-items-center rounded-full border-2 text-base font-bold transition',
                done && 'border-leaf-600 bg-leaf-600 text-white',
                current && 'border-navy-800 bg-marigold-300 text-navy-900 ring-4 ring-marigold-100',
                !done && !current && 'border-line-strong bg-card text-ink-faint',
              )}
            >
              {done ? <Check size={18} strokeWidth={3} aria-hidden /> : n}
            </span>
            <span
              className={cn(
                'text-[0.78rem] font-bold',
                current ? 'text-navy-900' : done ? 'text-leaf-700' : 'text-ink-faint',
              )}
            >
              {s.label}
              <span className="sr-only">{done ? ' (done)' : current ? ' (current step)' : ''}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
