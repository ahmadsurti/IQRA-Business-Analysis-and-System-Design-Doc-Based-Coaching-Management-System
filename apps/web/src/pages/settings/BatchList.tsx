import type { AcademicYear, Batch } from '@iqra/shared';
import { Archive, ArchiveRestore, Layers, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { api, unwrap } from '@/lib/api';
import { pluralize } from '@/lib/format';
import {
  Async,
  Badge,
  Button,
  EmptyState,
  Money,
  SectionTitle,
  SkeletonList,
  useToast,
} from '@/ui';
import { BatchSheet } from './BatchSheet';
import { ConfirmAction } from './ConfirmAction';
import { useBatches, useRefreshAll } from './queries';
import { stagger } from './stagger';

export function BatchList({ year }: { year: AcademicYear }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const batches = useBatches(year.id);
  const [editing, setEditing] = useState<Batch | 'new' | null>(null);
  const [toggling, setToggling] = useState<Batch | null>(null);

  const add = (
    <Button variant="accent" onClick={() => setEditing('new')}>
      <Plus size={18} aria-hidden /> New batch
    </Button>
  );

  return (
    <section role="tabpanel" aria-label={`Batches in ${year.label}`}>
      {/* The empty state below carries its own "New batch" button. */}
      <SectionTitle action={batches.data?.length === 0 ? undefined : add}>
        Batches in {year.label}
      </SectionTitle>
      <Async query={batches} skeleton={<SkeletonList rows={3} />}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState
              icon={<Layers size={28} />}
              title="Create your first batch"
              message={`A batch is a class group, like “Std 10 Maths”. Add one for ${year.label} and you can start admitting students into it.`}
              action={add}
            />
          ) : (
            <ul className="space-y-3">
              {[...items.filter((b) => b.active), ...items.filter((b) => !b.active)].map((b, i) => (
                <li key={b.id} className="card rise flex items-stretch" style={stagger(i)}>
                  <button
                    type="button"
                    onClick={() => setEditing(b)}
                    aria-label={`Edit ${b.name}`}
                    className="group flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-l-(--radius-card) p-4 text-left transition duration-150 hover:bg-navy-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span
                          className={`truncate font-display text-lg font-bold ${b.active ? 'text-navy-900' : 'text-ink-soft'}`}
                        >
                          {b.name}
                        </span>
                        {b.active ? null : <Badge>Archived</Badge>}
                      </span>
                      <span className="mt-0.5 block text-sm text-ink-soft">
                        <Money paise={b.monthlyFee} className="font-bold text-navy-900" /> a month
                      </span>
                      <span className="block text-[0.82rem] text-ink-faint">
                        {pluralize(b.studentCount, 'student')}
                      </span>
                    </span>
                    <Pencil
                      size={16}
                      className="shrink-0 text-ink-faint transition duration-150 group-hover:text-navy-700"
                      aria-hidden
                    />
                  </button>
                  <div className="flex items-center border-l border-line px-2">
                    <Button
                      variant="ghost"
                      onClick={() => setToggling(b)}
                      aria-label={`${b.active ? 'Archive' : 'Restore'} ${b.name}`}
                    >
                      {b.active ? (
                        <Archive size={18} aria-hidden />
                      ) : (
                        <ArchiveRestore size={18} aria-hidden />
                      )}
                      {b.active ? 'Archive' : 'Restore'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Async>

      {editing ? (
        <BatchSheet
          year={year}
          batch={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (saved, created) => {
            await refresh();
            setEditing(null);
            toast.success(
              created ? `Batch ${saved.name} created.` : `Batch ${saved.name} updated.`,
            );
          }}
        />
      ) : null}
      {toggling ? (
        <ConfirmAction
          title={toggling.active ? `Archive ${toggling.name}?` : `Restore ${toggling.name}?`}
          tone={toggling.active ? 'danger' : 'primary'}
          confirmLabel={toggling.active ? 'Archive batch' : 'Restore batch'}
          message={
            toggling.active ? (
              <>
                {toggling.studentCount > 0
                  ? `${pluralize(toggling.studentCount, 'student')} ${toggling.studentCount === 1 ? 'is' : 'are'} enrolled. `
                  : ''}
                Nothing is deleted: the batch keeps its students, fees and attendance history. It is
                left out of the batch choices for new work, and you can restore it at any time.
              </>
            ) : (
              'The batch will appear in batch choices again.'
            )
          }
          onClose={() => setToggling(null)}
          onConfirm={async () => {
            const saved = await unwrap(
              api.batches[':id'].$patch({
                param: { id: toggling.id },
                json: { active: !toggling.active },
              }),
            );
            await refresh();
            setToggling(null);
            toast.success(saved.active ? `${saved.name} restored.` : `${saved.name} archived.`);
          }}
        />
      ) : null}
    </section>
  );
}
