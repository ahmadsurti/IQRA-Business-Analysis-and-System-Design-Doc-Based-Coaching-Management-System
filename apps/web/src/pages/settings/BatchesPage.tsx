import { type AcademicYear, formatDate } from '@iqra/shared';
import { Check, Layers, Plus } from 'lucide-react';
import { useState } from 'react';
import { api, unwrap } from '@/lib/api';
import {
  Async,
  Badge,
  Button,
  EmptyState,
  PageHeader,
  Segmented,
  SkeletonList,
  useTabParam,
  useToast,
} from '@/ui';
import { BatchList } from './BatchList';
import { ConfirmAction } from './ConfirmAction';
import { useAcademicYears, useRefreshAll } from './queries';
import { YearSheet } from './YearSheet';

export default function BatchesPage() {
  const years = useAcademicYears();
  return (
    <>
      <PageHeader
        title="Batches & years"
        highlight="Batches"
        crumbs={[{ label: 'Settings', to: '/settings' }]}
        subtitle="Set up each academic year, then the batches students join."
      />
      <Async query={years} skeleton={<SkeletonList rows={3} />}>
        {(items) => <YearsAndBatches years={items} />}
      </Async>
    </>
  );
}

function YearsAndBatches({ years }: { years: AcademicYear[] }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [creating, setCreating] = useState(false);
  const [makingCurrent, setMakingCurrent] = useState(false);
  const fallback = years.find((y) => y.isCurrent) ?? years[0];
  const [yearId, setYearId] = useTabParam(
    years.map((y) => y.id),
    fallback?.id ?? '',
    'year',
  );
  const year = years.find((y) => y.id === yearId) ?? fallback;

  const newYearSheet = creating ? (
    <YearSheet
      years={years}
      onClose={() => setCreating(false)}
      onSaved={async (created) => {
        await refresh();
        setYearId(created.id);
        setCreating(false);
        toast.success(`Academic year ${created.label} created. Add its batches below.`);
      }}
    />
  ) : null;

  if (!year) {
    return (
      <>
        <EmptyState
          icon={<Layers size={28} />}
          title="Start with an academic year"
          message="Batches live inside an academic year, so create the first one, for example 2026-27."
          action={
            <Button variant="accent" onClick={() => setCreating(true)}>
              <Plus size={18} aria-hidden /> Create academic year
            </Button>
          }
        />
        {newYearSheet}
      </>
    );
  }

  return (
    <div className="space-y-8">
      <section aria-labelledby="year-heading" className="card card-pad rise">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="year-heading" className="font-display text-xl font-bold text-navy-900">
            Academic year
          </h2>
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden /> New year
          </Button>
        </div>
        <Segmented
          label="Choose an academic year"
          className="mt-3"
          value={year.id}
          onChange={setYearId}
          options={years.map((y) => ({ value: y.id, label: y.label }))}
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-paper-deep px-4 py-3">
          <div>
            <p className="num text-2xl font-black text-navy-900">{year.label}</p>
            <p className="text-sm text-ink-soft">
              {formatDate(year.startsOn)} to {formatDate(year.endsOn)}
            </p>
          </div>
          {year.isCurrent ? (
            <Badge tone="good">
              <Check size={12} aria-hidden /> Current year
            </Badge>
          ) : (
            <Button variant="secondary" onClick={() => setMakingCurrent(true)}>
              Make this the current year
            </Button>
          )}
        </div>
        <p className="mt-3 text-[0.85rem] text-ink-soft">
          The <strong className="font-semibold text-ink">current year</strong> is the one batch
          lists and student imports use by default. Switching it never changes or deletes anything
          that already exists.
        </p>
      </section>

      <BatchList year={year} />

      {newYearSheet}
      {makingCurrent ? (
        <ConfirmAction
          title={`Make ${year.label} the current year?`}
          message="From now on, new students, imports and batch lists start from this year. Existing students, fees and records are not changed, and you can switch back at any time."
          confirmLabel="Make current"
          onClose={() => setMakingCurrent(false)}
          onConfirm={async () => {
            await unwrap(
              api['academic-years'][':id']['set-current'].$post({ param: { id: year.id } }),
            );
            await refresh();
            setMakingCurrent(false);
            toast.success(`${year.label} is now the current year.`);
          }}
        />
      ) : null}
    </div>
  );
}
