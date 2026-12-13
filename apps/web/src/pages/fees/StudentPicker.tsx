import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import { api, unwrap } from '@/lib/api';
import { useDebounced } from '@/lib/useDebounced';
import { Avatar, ErrorState, Field, Input, Money, SkeletonList } from '@/ui';

/** Find the paying student by name, admission number or phone. Suggestions show before typing. */
export function StudentPicker({ onPick }: { onPick: (studentId: string) => void }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 300);
  const results = useQuery({
    queryKey: ['students', 'picker', q],
    queryFn: () => unwrap(api.students.$get({ query: { q, status: 'active', limit: '8' } })),
    placeholderData: keepPreviousData,
  });

  return (
    <div>
      <Field label="Which student paid?" hint="Search by name, admission number or phone number.">
        <div className="relative">
          <Search
            size={18}
            aria-hidden
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
          />
          <Input
            type="search"
            className="pl-10"
            autoComplete="off"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      </Field>
      <div className="mt-4" aria-live="polite">
        {results.isPending ? (
          <SkeletonList rows={3} />
        ) : results.isError ? (
          <ErrorState error={results.error} onRetry={() => void results.refetch()} />
        ) : results.data.items.length === 0 ? (
          <p className="rounded-xl bg-paper-deep px-4 py-6 text-center text-ink-soft">
            No active student matches "{q}". Check the spelling or try the admission number.
          </p>
        ) : (
          <ul className="card divide-line overflow-hidden">
            {results.data.items.map((s, i) => (
              <li key={s.id} className="rise" style={{ '--i': Math.min(i, 8) } as CSSProperties}>
                <button
                  type="button"
                  onClick={() => onPick(s.id)}
                  className="flex min-h-[4.25rem] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-navy-50 focus-visible:-outline-offset-4"
                >
                  <Avatar name={s.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold text-navy-900">{s.name}</span>
                    <span className="block truncate text-[0.82rem] text-ink-soft">
                      {s.admissionNo}
                      {s.batches.length ? ` · ${s.batches.map((b) => b.name).join(', ')}` : ''}
                    </span>
                  </span>
                  {s.outstanding ? (
                    <span className="shrink-0 text-right">
                      <Money paise={s.outstanding} className="block font-bold text-pen-600" />
                      <span className="text-[0.75rem] font-semibold text-ink-faint">due</span>
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
