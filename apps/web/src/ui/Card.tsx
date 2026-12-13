import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/format';

export function Card({
  className,
  pad = true,
  ...rest
}: ComponentProps<'div'> & { pad?: boolean }) {
  return <div className={cn('card', pad && 'card-pad', className)} {...rest} />;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="font-display text-xl font-bold text-navy-900">{children}</h2>
      {action}
    </div>
  );
}

type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'ink';
const toneClass: Record<Tone, string> = {
  neutral: 'text-navy-900',
  good: 'text-leaf-600',
  warn: 'text-marigold-700',
  bad: 'text-pen-600',
  ink: 'text-navy-900',
};

/** Big-number tile. Pass `to` to make the whole tile a link. `index` staggers the entrance. */
export function StatTile({
  label,
  value,
  hint,
  tone = 'neutral',
  to,
  index = 0,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
  to?: string;
  index?: number;
  icon?: ReactNode;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">{label}</span>
        {icon ? <span className="text-ink-faint">{icon}</span> : null}
      </div>
      <div className={cn('num mt-2 text-[1.9rem] font-bold leading-none', toneClass[tone])}>
        {value}
      </div>
      {hint ? <div className="mt-2 text-[0.8rem] font-medium text-ink-soft">{hint}</div> : null}
    </>
  );
  const cls = 'card card-pad rise block';
  const style = { '--i': index } as CSSProperties;
  return to ? (
    <Link
      to={to}
      className={cn(cls, 'transition hover:-translate-y-0.5 hover:border-line-strong')}
      style={style}
    >
      {body}
    </Link>
  ) : (
    <div className={cls} style={style}>
      {body}
    </div>
  );
}
