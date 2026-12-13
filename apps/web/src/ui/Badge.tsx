import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

export type BadgeTone = 'neutral' | 'info' | 'good' | 'warn' | 'bad';

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={cn('badge', `badge-${tone}`, className)}>{children}</span>;
}
