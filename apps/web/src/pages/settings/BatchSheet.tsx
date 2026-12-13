import { zodResolver } from '@hookform/resolvers/zod';
import { type Batch, batchSchema } from '@iqra/shared';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { Button, Field, Input, MoneyInput, Sheet } from '@/ui';

// Reuses the shared rules; only the "blank" message is friendlier than "expected number".
const formSchema = z.object({
  name: batchSchema.shape.name,
  monthlyFee: z
    .number({ error: 'Enter the monthly fee (0 if there is none)' })
    .pipe(batchSchema.shape.monthlyFee),
});
type Values = z.infer<typeof formSchema>;

/** Create a batch in `year`, or edit `batch`. The parent mounts it only while open. */
export function BatchSheet({
  year,
  batch,
  onClose,
  onSaved,
}: {
  year: { id: string; label: string };
  batch: Batch | null;
  onClose: () => void;
  onSaved: (batch: Batch, created: boolean) => void;
}) {
  const formId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: batch?.name ?? '', monthlyFee: batch?.monthlyFee },
  });
  useUnsavedGuard(isDirty);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = batch
        ? await unwrap(api.batches[':id'].$patch({ param: { id: batch.id }, json: values }))
        : await unwrap(
            api.batches.$post({ json: { ...values, academicYearId: year.id, active: true } }),
          );
      onSaved(saved, !batch);
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <Sheet
      open
      onClose={onClose}
      title={batch ? 'Edit batch' : `New batch · ${year.label}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            {batch ? 'Save changes' : 'Create batch'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="space-y-4">
        <Field
          label="Batch name"
          required
          error={errors.name?.message}
          hint="For example Std 10 Maths, or Morning NEET."
        >
          <Input autoComplete="off" data-autofocus {...register('name')} />
        </Field>
        <Field
          label="Default monthly fee"
          required
          error={errors.monthlyFee?.message}
          hint={
            batch
              ? 'A new default only applies to students you add afterwards. Students already in the batch keep their own fee.'
              : 'The starting fee when you add a student to this batch. You can still change it for each student.'
          }
        >
          <Controller
            control={control}
            name="monthlyFee"
            render={({ field }) => (
              <MoneyInput
                value={field.value ?? null}
                onChange={(paise) => field.onChange(paise ?? undefined)}
              />
            )}
          />
        </Field>
        {formError ? (
          <p
            role="alert"
            className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {formError}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
