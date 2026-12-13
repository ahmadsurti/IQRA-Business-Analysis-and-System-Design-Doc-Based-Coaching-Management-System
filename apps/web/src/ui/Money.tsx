import { formatINR } from '@iqra/shared';
import { cn } from '@/lib/format';

/** Serif tabular rupee amount. */
export function Money({ paise, className }: { paise: number; className?: string }) {
  return <span className={cn('num', className)}>{formatINR(paise)}</span>;
}
