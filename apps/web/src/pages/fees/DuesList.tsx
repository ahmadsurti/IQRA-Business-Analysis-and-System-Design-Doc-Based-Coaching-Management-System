import { type DuesRow, formatDate } from '@iqra/shared';
import { AlertCircle, CheckCircle2, MessageCircle, Plus, Search } from 'lucide-react';
import { type CSSProperties, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useSession } from '@/lib/auth';
import { pluralize } from '@/lib/format';
import { waLink, waMessages } from '@/lib/whatsapp';
import {
  Async,
  Avatar,
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  ExternalLink,
  Field,
  Input,
  Money,
  Segmented,
  Select,
  SkeletonList,
} from '@/ui';
import { batchNames, type DuesSort, overdueText, visibleDues } from './duesView';
import { useDues } from './feeQueries';

const SORTS = [
  { value: 'oldest', label: 'Oldest first' },
  { value: 'amount', label: 'Largest due' },
] as const;

function DueRow({ row, index }: { row: DuesRow; index: number }) {
  const { institute } = useSession();
  const reminder = row.contactPhone
    ? waLink(
        row.contactPhone,
        waMessages.feeReminder({
          parent: row.contactName,
          student: row.name,
          outstanding: row.outstanding,
          overdueMonths: row.overdueMonths,
          oldestOverdueOn: row.oldestOverdueOn,
          institute: institute.name,
          upiId: institute.upiId,
        }),
      )
    : null;
  const noPhoneId = `no-phone-${row.studentId}`;
  return (
    // The row is a link to the student's fees; the two actions sit below it, not inside it.
    <li
      className="card rise overflow-hidden"
      style={{ '--i': Math.min(index, 8) } as CSSProperties}
    >
      <Link
        to={`/students/${row.studentId}?tab=fees`}
        className="flex items-center gap-3 px-4 pb-2 pt-3.5 transition hover:bg-navy-50 focus-visible:-outline-offset-4"
      >
        <Avatar name={row.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold text-navy-900">{row.name}</span>
          <span className="block truncate text-[0.82rem] text-ink-soft">
            {row.batches.join(', ')} · {row.admissionNo}
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={row.overdueMonths > 0 ? 'bad' : 'warn'}>
              <AlertCircle size={12} aria-hidden />
              {overdueText(row)}
            </Badge>
            {row.oldestOverdueOn ? (
              <span className="text-[0.78rem] text-ink-faint">
                since {formatDate(row.oldestOverdueOn)}
              </span>
            ) : null}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <Money paise={row.outstanding} className="block text-xl font-bold text-pen-600" />
          <span className="text-[0.75rem] font-semibold text-ink-faint">outstanding</span>
        </span>
      </Link>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3.5 pt-1.5">
        {reminder ? (
          <ExternalLink
            href={reminder}
            variant="whatsapp"
            className="shrink-0"
            aria-label={`Remind ${row.name} on WhatsApp`}
          >
            <MessageCircle size={18} aria-hidden /> Remind
          </ExternalLink>
        ) : (
          <>
            <Button
              variant="whatsapp"
              className="shrink-0"
              disabled
              aria-label={`Remind ${row.name} on WhatsApp`}
              aria-describedby={noPhoneId}
            >
              <MessageCircle size={18} aria-hidden /> Remind
            </Button>
            <span
              id={noPhoneId}
              className="order-last w-full text-[0.78rem] text-ink-faint sm:order-none sm:w-auto"
            >
              No phone number saved. Add one on the student's page.
            </span>
          </>
        )}
        <ButtonLink
          to={`/fees/pay?student=${row.studentId}`}
          variant="secondary"
          className="flex-1 sm:flex-none"
          aria-label={`Record payment for ${row.name}`}
        >
          <Plus size={18} aria-hidden /> Record payment
        </ButtonLink>
      </div>
    </li>
  );
}

/** Who owes what. Sort, batch and search live in the URL so Back from a student lands on the same view. */
export function DuesList() {
  const query = useDues();
  const [params, setParams] = useSearchParams();
  const sort: DuesSort = params.get('sort') === 'amount' ? 'amount' : 'oldest';
  const batch = params.get('batch') ?? '';
  const q = params.get('q') ?? '';
  const set = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === '' || (key === 'sort' && value === 'oldest')) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );

  // One update: setSearchParams callbacks are not queued, so two calls in a row would drop the first.
  const clearFilters = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('q');
        next.delete('batch');
        return next;
      },
      { replace: true },
    );

  const rows = query.data?.items;
  const shown = useMemo(
    () => (rows ? visibleDues(rows, { sort, batch, q }) : []),
    [rows, sort, batch, q],
  );
  const batches = useMemo(() => (rows ? batchNames(rows) : []), [rows]);
  const total = shown.reduce((sum, r) => sum + r.outstanding, 0);
  const filtered = batch !== '' || q.trim() !== '';

  return (
    <section aria-labelledby="dues-title" className="mt-9">
      <h2 id="dues-title" className="mb-3 font-display text-xl font-bold text-navy-900">
        Dues
      </h2>
      <Async query={query} skeleton={<SkeletonList rows={4} />}>
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 size={26} />}
              title="Nobody owes anything"
              message="Every student is paid up to date. Record an advance or a new payment any time."
              action={
                <ButtonLink to="/fees/pay" variant="accent">
                  <Plus size={18} aria-hidden /> Record payment
                </ButtonLink>
              }
            />
          ) : (
            <>
              <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
                <Field label="Search by name or admission no.">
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
                      value={q}
                      onChange={(e) => set('q', e.target.value)}
                    />
                  </div>
                </Field>
                <Field label="Batch">
                  <Select value={batch} onChange={(e) => set('batch', e.target.value)}>
                    <option value="">All batches</option>
                    {batches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <Segmented
                  label="Sort dues"
                  options={[...SORTS]}
                  value={sort}
                  onChange={(v) => set('sort', v)}
                />
                <p className="text-[0.9rem] font-semibold text-ink-soft" aria-live="polite">
                  {pluralize(shown.length, 'student')} ·{' '}
                  <Money paise={total} className="text-pen-600" /> due
                </p>
              </div>
              {shown.length === 0 ? (
                <EmptyState
                  icon={<Search size={26} />}
                  title="No matching students"
                  message={`Nobody with dues matches${filtered ? ' these filters' : ''}.`}
                  action={
                    <Button variant="secondary" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <ul className="space-y-3">
                  {shown.map((row, i) => (
                    <DueRow key={row.studentId} row={row} index={i} />
                  ))}
                </ul>
              )}
            </>
          )
        }
      </Async>
    </section>
  );
}
