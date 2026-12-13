import { formatDate, todayIST } from '@iqra/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronDown, ScrollText, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api, unwrap } from '@/lib/api';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonList,
} from '@/ui';
import { AuditRow } from './AuditRow';
import {
  AUDIT_AREAS,
  type AuditFilters,
  actorLabel,
  filterAudit,
  isFiltering,
  NO_FILTERS,
} from './auditText';
import { istDate } from './instant';
import { stagger } from './stagger';

const PAGE_SIZE = 50;

export default function AuditPage() {
  const log = useInfiniteQuery({
    queryKey: ['settings', 'audit'],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      (await unwrap(api.audit.$get({ query: { limit: String(PAGE_SIZE), before: pageParam } })))
        .items,
    // Entries are paged by time: the next page is everything before the oldest one seen.
    getNextPageParam: (last) => (last.length >= PAGE_SIZE ? last.at(-1)?.at : undefined),
  });
  const [filters, setFilters] = useState<AuditFilters>(NO_FILTERS);
  const set = (patch: Partial<AuditFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const entries = useMemo(() => log.data?.pages.flat() ?? [], [log.data]);
  const actors = useMemo(
    () => [...new Set(entries.map(actorLabel))].sort((a, b) => a.localeCompare(b)),
    [entries],
  );
  const shown = useMemo(() => filterAudit(entries, filters), [entries, filters]);
  const days = useMemo(() => {
    const byDay = new Map<string, typeof shown>();
    for (const e of shown) {
      const day = istDate(e.at);
      const list = byDay.get(day);
      if (list) list.push(e);
      else byDay.set(day, [e]);
    }
    return [...byDay];
  }, [shown]);
  const today = todayIST();
  const filtering = isFiltering(filters);
  const clear = <Button onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>;

  return (
    <>
      <PageHeader
        title="Audit log"
        highlight="Audit"
        crumbs={[{ label: 'Settings', to: '/settings' }]}
        subtitle="Who changed what, and when. Newest first."
      />
      <aside className="rise mb-5 flex max-w-3xl gap-3 rounded-(--radius-card) border border-line bg-card p-4">
        <ShieldCheck className="mt-0.5 shrink-0 text-leaf-600" size={22} aria-hidden />
        <p className="text-[0.9rem] text-ink-soft">
          <strong className="text-navy-900">This log cannot be edited or deleted</strong>, by you,
          by staff or by the app. Each line is written at the moment something changes, so it is a
          record you can rely on if a payment or a setting is ever questioned. Passwords are never
          written to it.
        </p>
      </aside>

      {log.isPending ? (
        <SkeletonList rows={6} />
      ) : log.isError ? (
        <ErrorState error={log.error} onRetry={() => void log.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<ScrollText size={28} />}
          title="Nothing recorded yet"
          message="Payments, voids and settings changes will appear here as soon as they happen."
        />
      ) : (
        <>
          <details className="card group mb-6">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-bold text-navy-800 transition duration-150 hover:bg-navy-50 [&::-webkit-details-marker]:hidden">
              <SlidersHorizontal size={18} aria-hidden />
              Filter the log
              {filtering ? <Badge tone="info">On</Badge> : null}
              <ChevronDown
                size={18}
                className="ml-auto text-ink-faint transition duration-150 group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <div className="grid gap-3 border-t border-line p-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="What happened">
                <Select
                  value={filters.area}
                  onChange={(e) => set({ area: e.target.value as AuditFilters['area'] })}
                >
                  <option value="">Everything</option>
                  {AUDIT_AREAS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Who did it">
                <Select value={filters.actor} onChange={(e) => set({ actor: e.target.value })}>
                  <option value="">Anyone</option>
                  {actors.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3 sm:col-span-2">
                <Field label="From date">
                  <Input
                    type="date"
                    value={filters.from}
                    max={filters.to || undefined}
                    onChange={(e) => set({ from: e.target.value })}
                  />
                </Field>
                <Field label="To date">
                  <Input
                    type="date"
                    value={filters.to}
                    min={filters.from || undefined}
                    onChange={(e) => set({ to: e.target.value })}
                  />
                </Field>
              </div>
              <p className="text-[0.8rem] text-ink-faint sm:col-span-2 lg:col-span-4">
                Filters narrow the entries loaded so far. Load older entries to search further back.
              </p>
            </div>
          </details>
          {filtering ? (
            <div className="-mt-3 mb-6 flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => setFilters(NO_FILTERS)}>
                Clear filters
              </Button>
              <p className="text-sm text-ink-soft" aria-live="polite">
                Showing {shown.length} of the {entries.length} entries loaded so far.
              </p>
            </div>
          ) : null}

          {shown.length === 0 ? (
            <EmptyState
              icon={<ScrollText size={28} />}
              title="No matching entries"
              message={
                log.hasNextPage
                  ? 'Nothing in the entries loaded so far matches. Clear the filters, or load older entries to search further back.'
                  : 'Nothing in the log matches these filters.'
              }
              action={clear}
            />
          ) : (
            <div className="space-y-6">
              {days.map(([day, items], d) => (
                <section key={day} aria-label={formatDate(day)}>
                  <h2 className="eyebrow mb-2">
                    {formatDate(day)}
                    {day === today ? ' · Today' : ''}
                  </h2>
                  <ul
                    className="card divide-line rise overflow-hidden"
                    style={stagger(Math.min(d, 6))}
                  >
                    {items.map((e) => (
                      <AuditRow key={e.id} entry={e} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          <div className="mt-8 text-center">
            {log.isFetchNextPageError ? (
              <p role="alert" className="mb-3 text-sm font-semibold text-pen-700">
                Could not load older entries. Check your connection and try again.
              </p>
            ) : null}
            {log.hasNextPage ? (
              <Button
                variant="secondary"
                size="lg"
                loading={log.isFetchingNextPage}
                onClick={() => void log.fetchNextPage()}
              >
                Load older entries
              </Button>
            ) : (
              <p className="text-sm text-ink-faint">That is the start of the log.</p>
            )}
          </div>
        </>
      )}
    </>
  );
}
