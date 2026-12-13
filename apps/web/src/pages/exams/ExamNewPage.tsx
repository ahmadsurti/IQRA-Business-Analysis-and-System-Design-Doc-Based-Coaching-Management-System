import { zodResolver } from '@hookform/resolvers/zod';
import { type Batch, examSchema, todayIST } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Layers } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { useBatches } from '@/pages/settings/queries';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonList,
  useToast,
} from '@/ui';
import { refreshExams } from './examQueries';
import { type ExamFormValues, SubjectFields } from './SubjectFields';

const crumbs = [
  { label: 'Home', to: '/' },
  { label: 'Exams', to: '/exams' },
];

function ExamForm({ batches }: { batches: Batch[] }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const form = useForm<ExamFormValues>({
    resolver: zodResolver(examSchema),
    defaultValues: {
      batchId: batches.length === 1 ? (batches[0]?.id ?? '') : '',
      title: '',
      heldOn: todayIST(),
      subjects: [{ name: '', maxMarks: 100 }],
    },
  });
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = form;

  // Navigate from an effect so the guard has already seen `createdId` and lets the page go without a warning.
  useUnsavedGuard(isDirty && createdId === null);
  useEffect(() => {
    if (createdId) navigate(`/exams/${createdId}`);
  }, [createdId, navigate]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { exam } = await unwrap(api.exams.$post({ json: values }));
      void refreshExams(qc);
      toast.success(`${exam.title} is set up. Enter the marks as they come in.`);
      setCreatedId(exam.id);
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="max-w-2xl space-y-7">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Batch" required error={errors.batchId?.message} className="sm:col-span-2">
            <Select {...register('batchId')}>
              <option value="">Choose a batch</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Exam name" required error={errors.title?.message}>
            <Input
              autoComplete="off"
              maxLength={80}
              placeholder="e.g. Unit Test 1"
              {...register('title')}
            />
          </Field>
          <Field
            label="Exam date"
            required
            error={errors.heldOn?.message}
            hint="A future date is fine for a test that is coming up."
          >
            <Input type="date" {...register('heldOn')} />
          </Field>
        </div>

        <SubjectFields />

        {formError ? (
          <p
            role="alert"
            className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {formError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" loading={isSubmitting} className="min-w-44">
            Create exam
          </Button>
          <ButtonLink to="/exams" variant="ghost" size="lg">
            Cancel
          </ButtonLink>
        </div>
      </form>
    </FormProvider>
  );
}

/** /exams/new for owner and staff. A new exam lands on its marks grid, ready to type into. */
export default function ExamNewPage() {
  const { user } = useSession();
  const batches = useBatches();
  const active = (batches.data ?? []).filter((b) => b.active);

  return (
    <>
      <PageHeader
        title="New exam"
        highlight="exam"
        crumbs={crumbs}
        subtitle="Pick the batch and the subjects. You enter the marks next."
      />
      {batches.isPending ? (
        <SkeletonList rows={3} />
      ) : batches.isError ? (
        <ErrorState error={batches.error} onRetry={() => void batches.refetch()} />
      ) : active.length === 0 ? (
        <EmptyState
          icon={<Layers size={26} />}
          title="No batches to set an exam for"
          message={
            user.role === 'owner'
              ? 'An exam belongs to a batch. Add a batch first, then come back.'
              : 'An exam belongs to a batch. Ask the owner to add one.'
          }
          action={
            user.role === 'owner' ? (
              <ButtonLink to="/settings/batches">Add a batch</ButtonLink>
            ) : (
              <ButtonLink to="/exams" variant="secondary">
                Back to exams
              </ButtonLink>
            )
          }
        />
      ) : (
        <ExamForm batches={active} />
      )}
    </>
  );
}
