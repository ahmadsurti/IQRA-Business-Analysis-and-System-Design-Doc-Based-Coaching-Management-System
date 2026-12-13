import { zodResolver } from '@hookform/resolvers/zod';
import { type StudentDetail, studentUpdateSchema } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { Button, Sheet, useToast } from '@/ui';
import { refreshPeople } from './queries';
import { StudentFields } from './StudentFields';

// The shared update schema is a partial, so "at least one parent phone" cannot live in it; the form
// always holds all three numbers, so the rule can be checked here (the server checks it too).
const editSchema = studentUpdateSchema.refine(
  (v) => Boolean(v.fatherPhone || v.motherPhone || v.altPhone),
  { message: 'Add at least one parent phone number', path: ['fatherPhone'] },
);
type In = z.input<typeof editSchema>;
type Out = z.output<typeof editSchema>;

const valuesOf = (s: StudentDetail): In => ({
  name: s.name,
  gender: s.gender ?? '',
  dob: s.dob ?? '',
  school: s.school ?? '',
  address: s.address ?? '',
  fatherName: s.fatherName ?? '',
  fatherPhone: s.fatherPhone ?? '',
  motherName: s.motherName ?? '',
  motherPhone: s.motherPhone ?? '',
  altPhone: s.altPhone ?? '',
  primaryContact: s.primaryContact,
  notes: s.notes ?? '',
});

/** Edit details and contacts. Batch, fee and status have their own actions. Render it only while open. */
export function EditStudentSheet({
  student,
  onClose,
}: {
  student: StudentDetail;
  onClose: () => void;
}) {
  const formId = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<In, unknown, Out>({
    resolver: zodResolver(editSchema),
    defaultValues: valuesOf(student),
  });
  const {
    handleSubmit,
    setError,
    formState: { isDirty, isSubmitting },
  } = form;
  useUnsavedGuard(isDirty);

  const close = () => {
    if (!isDirty || window.confirm('Discard your changes?')) onClose();
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await unwrap(api.students[':id'].$patch({ param: { id: student.id }, json: values }));
      void refreshPeople(qc);
      toast.success('Changes saved.');
      onClose();
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <Sheet
      open
      onClose={close}
      title="Edit student"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            Save changes
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id={formId} onSubmit={onSubmit} noValidate className="space-y-5">
          <StudentFields plain />
          {formError ? (
            <p
              role="alert"
              className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
            >
              {formError}
            </p>
          ) : null}
        </form>
      </FormProvider>
    </Sheet>
  );
}
