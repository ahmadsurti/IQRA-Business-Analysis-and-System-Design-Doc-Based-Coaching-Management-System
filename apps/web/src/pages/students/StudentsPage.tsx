import { can, type StudentListItem } from '@iqra/shared';
import { AlertCircle, ChevronRight, Phone, Plus, Search, Upload, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useSession } from '@/lib/auth';
import { cn, formatPhone, pluralize } from '@/lib/format';
import { useDebounced } from '@/lib/useDebounced';
import { stagger } from '@/pages/home/stagger';
import { useBatches } from '@/pages/settings/queries';
import {
  Avatar,
  Badge,
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Input,
  Money,
  PageHeader,
  Segmented,
  Select,
  SkeletonList,
} from '@/ui';
import { type StudentFilter, useStudentList } from './queries';

const STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'all', label: 'All' },
] as const;

function StudentRow({
  student: s,
  index,
  showDues,
}: {
  student: StudentListItem;
  index: number;
  showDues: boolean;
}) {
  const owes = showDues && s.outstanding !== undefined && s.outstanding > 0;
  return (
    <li className="rise" style={stagger(index)}>
      <Link
        to={`/students/${s.id}`}
        className="card card-pad flex items-center gap-3 transition hover:-translate-y-0.5 hover:border-line-strong active:translate-y-0"
      >
        <Avatar name={s.name} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-bold text-navy-900">{s.name}</span>
            {s.status === 'inactive' ? <Badge>Inactive</Badge> : null}
          </span>
          <span className="block truncate text-[0.82rem] text-ink-soft">
            <span className="num font-semibold">{s.admissionNo}</span>
            {s.batches.length > 0 ? ` · ${s.batches.map((b) => b.name).join(', ')}` : ' · No batch'}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.82rem] text-ink-faint">
            <span className="flex items-center gap-1">
              <Phone size={12} aria-hidden />
              {formatPhone(s.contactPhone)}
            </span>
            {owes ? (
              <Badge tone="bad">
                <AlertCircle size={12} aria-hidden />
                <Money paise={s.outstanding as number} /> due
              </Badge>
            ) : null}
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-ink-faint" aria-hidden />
      </Link>
    </li>
  );
}

/** /students for owner and staff. Search, batch and status live in the URL so Back from a profile keeps the view. */
export default function StudentsPage() {
  const { user } = useSession();
  const canWrite = can(user.role, 'students:write');
  const showDues = can(user.role, 'fees:manage');
  const batches = useBatches();
  const [params, setParams] = useSearchParams();

  const batchId = params.get('batch') ?? '';
  const rawStatus = params.get('status');
  const status: StudentFilter['status'] =
    rawStatus === 'inactive' || rawStatus === 'all' ? rawStatus : 'active';
  const [text, setText] = useState(params.get('q') ?? '');
  const q = useDebounced(text.trim());

  const setParam = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === '' || (key === 'status' && value === 'active')) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );

  // The URL follows the search box once typing pauses (the guard stops this from re-navigating to itself).
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (q) next.set('q', q);
          else next.delete('q');
          return next;
        },
        { replace: true },
      );
    }
  }, [q, params, setParams]);

  const list = useStudentList({ q, batchId, status });
  const hasFilters = Boolean(text || batchId || status !== 'active');
  const clearFilters = () => {
    setText('');
    setParams({}, { replace: true });
  };

  const total = list.data?.pages[0]?.total ?? 0;
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];

  const addActions = canWrite ? (
    <>
      <ButtonLink to="/students/new" variant="accent">
        <Plus size={18} aria-hidden /> Add student
      </ButtonLink>
      <ButtonLink to="/students/import" variant="secondary">
        <Upload size={18} aria-hidden /> Import CSV
      </ButtonLink>
    </>
  ) : undefined;

  return (
    <>
      <PageHeader
        title="Students"
        highlight="Students"
        crumbs={[{ label: 'Home', to: '/' }]}
        subtitle="Everyone enrolled at the institute. Tap a name to open their profile."
        actions={addActions}
      />

      <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-center">
        <div className="relative">
          <Search
            size={18}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Search students"
            placeholder="Name, admission no. or phone"
            autoComplete="off"
            className="pl-10"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <Select
          aria-label="Batch"
          value={batchId}
          onChange={(e) => setParam('batch', e.target.value)}
        >
          <option value="">All batches</option>
          {(batches.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
              {b.active ? '' : ' (archived)'}
            </option>
          ))}
        </Select>
        <Segmented
          label="Status"
          options={[...STATUSES]}
          value={status}
          onChange={(v) => setParam('status', v)}
        />
      </div>

      {list.isPending ? (
        <SkeletonList rows={6} />
      ) : list.isError && !list.data ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        hasFilters ? (
          <EmptyState
            icon={<Search size={26} />}
            title="No students match"
            message="Check the spelling, or try a shorter part of the name or phone number."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Users size={26} />}
            title="No students yet"
            message={
              canWrite
                ? 'Add the first student, or bring in the whole register at once from a CSV file.'
                : 'The owner has not added any students yet.'
            }
            action={<div className="flex flex-wrap justify-center gap-2">{addActions}</div>}
          />
        )
      ) : (
        <section aria-label="Student list" aria-busy={list.isPlaceholderData}>
          <p className="mb-3 text-[0.85rem] font-semibold text-ink-soft" aria-live="polite">
            {items.length < total
              ? `Showing ${items.length} of ${pluralize(total, 'student')}`
              : pluralize(total, 'student')}
          </p>
          <ul
            className={cn('space-y-3 transition-opacity', list.isPlaceholderData && 'opacity-60')}
          >
            {items.map((s, i) => (
              <StudentRow key={s.id} student={s} index={i} showDues={showDues} />
            ))}
          </ul>
          {list.hasNextPage ? (
            <div className="mt-5 flex flex-col items-center gap-2">
              {list.isFetchNextPageError ? (
                <p role="alert" className="text-sm font-semibold text-pen-700">
                  Could not load more. Check your connection and try again.
                </p>
              ) : null}
              <Button
                variant="secondary"
                block
                className="sm:w-auto"
                loading={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                Load more
              </Button>
            </div>
          ) : null}
        </section>
      )}
    </>
  );
}
