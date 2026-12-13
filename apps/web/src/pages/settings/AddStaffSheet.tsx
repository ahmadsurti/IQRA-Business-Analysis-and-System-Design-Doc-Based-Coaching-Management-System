import { zodResolver } from '@hookform/resolvers/zod';
import { type Credentials, staffCreateSchema, type UserListItem } from '@iqra/shared';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { Button, Field, Input, Sheet } from '@/ui';

type FormIn = z.input<typeof staffCreateSchema>;
type FormOut = z.output<typeof staffCreateSchema>;

/** Create a staff login. The parent mounts it only while open and hands the credentials straight on. */
export function AddStaffSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (result: { user: UserListItem; credentials: Credentials }) => void;
}) {
  const formId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(staffCreateSchema),
    defaultValues: { name: '', phone: '' },
  });
  useUnsavedGuard(isDirty);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      // Not a useMutation: its result would sit in the mutation cache, and this holds a password.
      onCreated(await unwrap(api.users.staff.$post({ json: values })));
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <Sheet
      open
      onClose={onClose}
      title="Add a staff member"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            Create login
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-ink-soft">
        Staff can take attendance, enter exam marks and post notices. They cannot see fees, settings
        or exports.
      </p>
      <form id={formId} onSubmit={onSubmit} noValidate className="space-y-4">
        <Field label="Full name" required error={errors.name?.message}>
          <Input autoComplete="off" data-autofocus {...register('name')} />
        </Field>
        <Field
          label="Mobile number"
          required
          error={errors.phone?.message}
          hint="This becomes their login ID. You will get a temporary password to give them."
        >
          <Input
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="98765 43210"
            {...register('phone')}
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
