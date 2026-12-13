import type { StudentDetail } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { useBatches } from '@/pages/settings/queries';
import { Button, ErrorState, Field, Select, Sheet, useToast } from '@/ui';
import { refreshPeople } from './queries';

export type Enrollment = StudentDetail['enrollments'][number];

export function ChangeBatchSheet({
  student,
  current,
  onClose,
}: {
  student: StudentDetail;
  current: Enrollment[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const batches = useBatches();
  const [target, setTarget] = useState('');
  // With one batch the usual meaning of "change" is "move", so leaving it is the default.
  const [leaving, setLeaving] = useState<string[]>(
    current.length === 1 ? [current[0]?.batchId ?? ''] : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inBatch = new Set(current.map((e) => e.batchId));
  const choices = (batches.data ?? []).filter((b) => b.active && !inBatch.has(b.id));
  const name = (id: string) => choices.find((b) => b.id === id)?.name ?? 'the new batch';

  const submit = async () => {
    setBusy(true);
    setError(null);
    const param = { id: student.id };
    try {
      // Join first: if the new batch refuses (full of rules, archived), nothing has been taken away.
      await unwrap(api.students[':id'].enrollments.$post({ param, json: { batchId: target } }));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      return;
    }
    try {
      for (const batchId of leaving) {
        await unwrap(
          api.students[':id'].enrollments[':batchId'].$delete({ param: { ...param, batchId } }),
        );
      }
    } catch (e) {
      void refreshPeople(qc);
      setError(`Added to ${name(target)}, but could not remove the old batch: ${errorMessage(e)}`);
      setBusy(false);
      return;
    }
    void refreshPeople(qc);
    toast.success(
      leaving.length > 0
        ? `${student.name} moved to ${name(target)}.`
        : `${student.name} added to ${name(target)}.`,
    );
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Change batch"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!target} loading={busy}>
            {leaving.length > 0 ? 'Move' : 'Add to batch'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {batches.isError ? (
          <ErrorState error={batches.error} onRetry={() => void batches.refetch()} />
        ) : (
          <Field
            label="New batch"
            hint={
              batches.isSuccess && choices.length === 0
                ? 'There is no other open batch to move them to.'
                : undefined
            }
          >
            <Select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={batches.isPending}
            >
              <option value="">{batches.isPending ? 'Loading batches…' : 'Choose a batch…'}</option>
              {choices.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} · {b.academicYearLabel}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <fieldset>
          <legend className="label">Leave these batches</legend>
          <div className="space-y-2">
            {current.map((e) => (
              <label
                key={e.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-white px-3.5"
              >
                <input
                  type="checkbox"
                  className="size-5 accent-navy-800"
                  checked={leaving.includes(e.batchId)}
                  onChange={(ev) =>
                    setLeaving((prev) =>
                      ev.target.checked
                        ? [...prev, e.batchId]
                        : prev.filter((x) => x !== e.batchId),
                    )
                  }
                />
                <span className="text-[0.95rem] font-semibold text-navy-900">{e.batchName}</span>
              </label>
            ))}
          </div>
          <p className="field-hint">
            Leave none ticked to keep them in every batch they are in now.
          </p>
        </fieldset>

        <p className="rounded-xl bg-marigold-50 px-3.5 py-3 text-sm text-ink-soft">
          Their monthly fee does <strong className="text-navy-900">not</strong> change with the
          batch. Change it on the Fees tab if the new batch charges differently.
        </p>
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}
