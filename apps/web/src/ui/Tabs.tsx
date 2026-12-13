import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { cn } from '@/lib/format';

export interface TabOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

/** Segmented tab control (role=tablist). Controlled; pair with useTabParam to keep the tab in the URL. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: TabOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('segmented max-w-full overflow-x-auto', className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count != null ? (
            <span className="ml-1.5 rounded-full bg-paper-deep px-1.5 text-[0.7rem] text-ink-soft">
              {o.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** The selected tab lives in ?tab= so refresh, back and shared links land on the same tab. */
export function useTabParam<T extends string>(
  allowed: readonly T[],
  fallback: T,
  key = 'tab',
): [T, (v: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(key);
  const value = (allowed as readonly string[]).includes(raw ?? '') ? (raw as T) : fallback;
  const set = useCallback(
    (v: T) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (v === fallback) next.delete(key);
          else next.set(key, v);
          return next;
        },
        { replace: true },
      ),
    [setParams, key, fallback],
  );
  return [value, set];
}
