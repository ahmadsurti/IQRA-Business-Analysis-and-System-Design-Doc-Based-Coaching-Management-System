import { zodResolver } from '@hookform/resolvers/zod';
import {
  type AcademicYear,
  academicYearLabel,
  academicYearSchema,
  isValidDate,
  todayIST,
} from '@iqra/shared';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { Button, Field, Input, Sheet } from '@/ui';
import { suggestYearBounds } from './academics';

type Values = z.infer<typeof academicYearSchema>;

/** Create an academic year. The parent mounts it only while open. */
export function YearSheet({
  years,
  onClose,
  onSaved,
}: {
  years: AcademicYear[];
  onClose: () => void;
  onSaved: (year: AcademicYear) => void;
}) {
  const formId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(academicYearSchema),
    defaultValues: suggestYearBounds(years, todayIST()),
  });
  useUnsavedGuard(isDirty);
  const startsOn = watch('startsOn');

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      onSaved(await unwrap(api['academic-years'].$post({ json: values })));
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <Sheet
      open
      onClose={onClose}
      title="New academic year"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            Create year
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts on" required error={errors.startsOn?.message}>
            <Input type="date" data-autofocus {...register('startsOn')} />
          </Field>
          <Field label="Ends on" required error={errors.endsOn?.message}>
            <Input type="date" {...register('endsOn')} />
          </Field>
        </div>
        <p className="text-sm text-ink-soft">
          {isValidDate(startsOn) ? (
            <>
              It will be called{' '}
              <strong className="num text-navy-900">{academicYearLabel(startsOn)}</strong>.{' '}
            </>
          ) : null}
          Creating a year does not change the current one; you choose that separately.
        </p>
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
