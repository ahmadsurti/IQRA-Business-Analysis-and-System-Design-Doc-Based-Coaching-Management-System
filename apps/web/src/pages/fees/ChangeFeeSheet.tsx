import { zodResolver } from '@hookform/resolvers/zod';
import {
  currentPeriodIST,
  type FeeStatement,
  feePlanSchema,
  formatINR,
  periodLabel,
} from '@iqra/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { Button, Field, MoneyInput, Select, Sheet, useToast } from '@/ui';
import { effectiveFromChoices } from './changeFee';
import { feeKeys, invalidateMoney } from './feeQueries';

type Values = z.input<typeof feePlanSchema>;
const FORM_ID = 'change-fee-form';

/** Owner-only: a new monthly fee from a chosen month. The server re-issues the unpaid months and never touches paid ones. */
export function ChangeFeeSheet({
  statement,
  open,
  onClose,
}: {
  statement: FeeStatement;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const studentId = statement.student.id;
  const [formError, setFormError] = useState<string | null>(null);

  const { options, initial } = useMemo(
    () =>
      effectiveFromChoices(statement.lines, statement.plan?.lastPeriod ?? null, currentPeriodIST()),
    [statement.lines, statement.plan?.lastPeriod],
  );
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(feePlanSchema),
    defaultValues: { monthlyFee: statement.plan?.monthlyFee, effectiveFrom: initial },
  });

  // Start from the current numbers each time the sheet opens.
  useEffect(() => {
    if (open) {
      reset({ monthlyFee: statement.plan?.monthlyFee, effectiveFrom: initial });
      setFormError(null);
    }
  }, [open, reset, statement.plan?.monthlyFee, initial]);

  const save = useMutation({
    mutationFn: (values: z.output<typeof feePlanSchema>) =>
      unwrap(api.students[':id']['fee-plan'].$put({ param: { id: studentId }, json: values })),
    onSuccess: async (updated, values) => {
      qc.setQueryData(feeKeys.statement(studentId), updated);
      await invalidateMoney(qc);
      toast.success(
        `Monthly fee is now ${formatINR(values.monthlyFee)} from ${periodLabel(values.effectiveFrom)}.`,
      );
      onClose();
    },
    onError: (e) => {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    },
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Change monthly fee"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} loading={save.isPending}>
            Save new fee
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        className="space-y-4"
        onSubmit={handleSubmit((values) => {
          setFormError(null);
          save.mutate(values as z.output<typeof feePlanSchema>);
        })}
      >
        <p className="text-[0.9rem] text-ink-soft">
          Months already paid in full never change. From the month you choose, every month that is
          not fully paid is re-issued at the new fee; earlier months stay as they are.
        </p>
        <Field
          label="New monthly fee"
          required
          error={errors.monthlyFee ? 'Enter the new monthly fee' : undefined}
          hint={statement.plan ? `Now ${formatINR(statement.plan.monthlyFee)} a month.` : undefined}
        >
          <Controller
            control={control}
            name="monthlyFee"
            render={({ field }) => (
              <MoneyInput
                value={field.value ?? null}
                onChange={(v) => field.onChange(v ?? undefined)}
                autoFocus
              />
            )}
          />
        </Field>
        <Field label="Applies from" required error={errors.effectiveFrom?.message}>
          <Select {...register('effectiveFrom')}>
            {options.map((p) => (
              <option key={p} value={p}>
                {periodLabel(p)}
              </option>
            ))}
          </Select>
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
