import { zodResolver } from '@hookform/resolvers/zod';
import {
  type Credentials,
  formatINR,
  isValidDate,
  paiseToInput,
  periodLabel,
  periodsBetween,
  type StudentDetail,
  studentCreateSchema,
  todayIST,
} from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { useAcademicYears, useBatches } from '@/pages/settings/queries';
import {
  Button,
  ButtonLink,
  ErrorState,
  Field,
  Input,
  MoneyInput,
  PageHeader,
  Select,
  useToast,
} from '@/ui';
import { refreshPeople } from './queries';
import { StudentAdmitted } from './StudentAdmitted';
import { Group, StudentFields } from './StudentFields';

type In = z.input<typeof studentCreateSchema>;
type Out = z.output<typeof studentCreateSchema>;

const blank = (): In => ({
  name: '',
  gender: '',
  dob: '',
  school: '',
  address: '',
  fatherName: '',
  fatherPhone: '',
  motherName: '',
  motherPhone: '',
  altPhone: '',
  primaryContact: 'father',
  notes: '',
  batchId: '',
  monthlyFee: null,
  joinedOn: todayIST(),
});

/** /students/new (owner): admits a student, creates the family login and the fee plan in one go. */
export default function StudentNewPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const batches = useBatches();
  const years = useAcademicYears();
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<StudentDetail | null>(null);
  // Held only until the sheet is closed; never in the query cache.
  const [credentials, setCredentials] = useState<Credentials | null>(null);

  const form = useForm<In, unknown, Out>({
    resolver: zodResolver(studentCreateSchema),
    defaultValues: blank(),
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    watch,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = form;

  const open = (batches.data ?? []).filter((b) => b.active);
  const batch = open.find((b) => b.id === watch('batchId'));
  const batchFee = batch?.monthlyFee;

  // Choosing a batch fills in its fee. A fee the owner typed for this student (a concession) is kept,
  // unless it is still just the previous batch's default.
  const lastDefault = useRef<number | null>(null);
  useEffect(() => {
    if (batchFee === undefined) return;
    const typed = getValues('monthlyFee');
    if (typed == null || typed === lastDefault.current) {
      setValue('monthlyFee', batchFee, { shouldDirty: true });
    }
    lastDefault.current = batchFee;
  }, [batchFee, getValues, setValue]);

  // What the owner is signing up for: one charge per month from the joining month to the end of the year.
  const joinedOn = watch('joinedOn');
  const fee = watch('monthlyFee') ?? batchFee ?? 0;
  const yearEnd = years.data?.find((y) => y.id === batch?.academicYearId)?.endsOn;
  const start = joinedOn && isValidDate(joinedOn) ? joinedOn : todayIST();
  const months = yearEnd ? periodsBetween(start.slice(0, 7), yearEnd.slice(0, 7)) : [];

  useUnsavedGuard(isDirty && !created);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await unwrap(api.students.$post({ json: values }));
      void refreshPeople(qc);
      toast.success(`${res.student.name} admitted as ${res.student.admissionNo}.`);
      setCreated(res.student);
      setCredentials(res.credentials);
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  const header = (
    <PageHeader
      title="New student"
      highlight="student"
      crumbs={[{ label: 'Students', to: '/students' }]}
      subtitle="Adds the student, a family login and the monthly fee plan together."
    />
  );

  if (created) {
    return (
      <>
        {header}
        <StudentAdmitted
          student={created}
          credentials={credentials}
          onCredentialsClosed={() => setCredentials(null)}
          onAddAnother={() => {
            reset(blank());
            setCreated(null);
          }}
        />
      </>
    );
  }

  return (
    <>
      {header}
      <FormProvider {...form}>
        <form onSubmit={onSubmit} noValidate className="mx-auto max-w-2xl space-y-5">
          <StudentFields />

          <Group title="Batch & fee">
            {batches.isError ? (
              <div className="sm:col-span-2">
                <ErrorState error={batches.error} onRetry={() => void batches.refetch()} />
              </div>
            ) : (
              <Field
                label="Batch"
                required
                error={errors.batchId?.message}
                hint={
                  batches.isSuccess && open.length === 0
                    ? 'There are no open batches yet. Add one in Settings first.'
                    : undefined
                }
                className="sm:col-span-2"
              >
                <Select disabled={batches.isPending} {...register('batchId')}>
                  <option value="">
                    {batches.isPending ? 'Loading batches…' : 'Choose a batch…'}
                  </option>
                  {open.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} · {b.academicYearLabel}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field
              label="Monthly fee"
              error={errors.monthlyFee?.message}
              hint={
                batch
                  ? `The batch fee is ${formatINR(batch.monthlyFee)}.`
                  : 'Filled in from the batch.'
              }
            >
              <Controller
                control={control}
                name="monthlyFee"
                render={({ field }) => (
                  <MoneyInput
                    value={field.value ?? null}
                    onChange={field.onChange}
                    placeholder={batch ? paiseToInput(batch.monthlyFee) : '0'}
                  />
                )}
              />
            </Field>
            <Field label="Joining date" error={errors.joinedOn?.message}>
              <Input type="date" {...register('joinedOn')} />
            </Field>
            {months.length > 0 ? (
              <p
                aria-live="polite"
                className="rounded-xl bg-marigold-50 px-3.5 py-3 text-sm text-ink-soft sm:col-span-2"
              >
                Fees start in{' '}
                <strong className="text-navy-900">{periodLabel(months[0] as string)}</strong>:{' '}
                {months.length} monthly {months.length === 1 ? 'charge' : 'charges'} up to{' '}
                {periodLabel(months[months.length - 1] as string)}, {formatINR(fee * months.length)}{' '}
                in total.
              </p>
            ) : null}
          </Group>

          {formError ? (
            <p
              role="alert"
              className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
            >
              {formError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 pb-4">
            <Button type="submit" size="lg" loading={isSubmitting} className="flex-1 sm:flex-none">
              Add student
            </Button>
            <ButtonLink to="/students" variant="ghost" size="lg">
              Cancel
            </ButtonLink>
          </div>
        </form>
      </FormProvider>
    </>
  );
}
