import type { UseQueryResult } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import type { ReactNode } from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/format';
import { Button } from './Button';

export const Skeleton = ({ className }: { className?: string }) => (
  <div className={cn('skeleton h-4', className)} aria-hidden />
);

export function SkeletonList({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <div key={i} className="card card-pad flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon?: ReactNode;
  title: string;
  message?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="ruled rounded-(--radius-card) border border-line px-6 py-12 text-center">
      {icon ? (
        <div className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-marigold-100 text-marigold-700">
          {icon}
        </div>
      ) : null}
      <p className="font-display text-xl font-bold text-navy-900">{title}</p>
      {message ? (
        <p className="mx-auto mt-1.5 max-w-sm text-[0.95rem] text-ink-soft">{message}</p>
      ) : null}
      {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div
      className="rounded-(--radius-card) border border-pen-100 bg-pen-50 px-6 py-10 text-center"
      role="alert"
    >
      <AlertTriangle className="mx-auto mb-2 text-pen-600" />
      <p className="font-bold text-pen-700">{errorMessage(error)}</p>
      {onRetry ? (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/** Standard loading / error / data handling for a query, so every screen behaves the same. */
export function Async<T>({
  query,
  skeleton,
  children,
}: {
  query: UseQueryResult<T>;
  skeleton?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <>{skeleton ?? <SkeletonList />}</>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}
