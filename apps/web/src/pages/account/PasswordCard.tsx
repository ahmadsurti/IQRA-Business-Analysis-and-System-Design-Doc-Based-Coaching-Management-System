import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema } from '@iqra/shared';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { stagger } from '@/pages/home/stagger';
import { Button, Field, Input, useToast } from '@/ui';

type Values = z.infer<typeof changePasswordSchema>;

/** Voluntary password change. The forced first-login change has its own full-screen page. */
export function PasswordCard() {
  const { user } = useSession();
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  useUnsavedGuard(isDirty);

  // Plain async handler, not useMutation: a mutation's variables would sit in the cache holding a password.
  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setDone(false);
    try {
      await unwrap(api.auth['change-password'].$post({ json: values }));
      reset();
      setDone(true);
      toast.success('Password changed.');
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  const type = show ? 'text' : 'password';
  return (
    <section aria-labelledby="password-h" className="card card-pad rise" style={stagger(3)}>
      <h2 id="password-h" className="font-display text-xl font-bold text-navy-900">
        Change password
      </h2>
      <p className="mt-1 text-[0.9rem] text-ink-soft">
        Use at least 8 characters that only you know. Changing it signs you out on every other phone
        and computer.
      </p>
      {done ? (
        <p
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl bg-leaf-50 px-3.5 py-3 text-[0.9rem] font-semibold text-leaf-700"
        >
          <CheckCircle2 size={20} className="mt-px shrink-0" aria-hidden />
          Your password is changed. Anywhere else you were signed in, you have been signed out.
        </p>
      ) : null}
      <form onSubmit={onSubmit} noValidate className="mt-4 space-y-4">
        {/* Lets a password manager file the new password under the right login. */}
        <input type="text" autoComplete="username" value={user.loginId} readOnly hidden />
        <Field label="Current password" error={errors.currentPassword?.message}>
          <Input type={type} autoComplete="current-password" {...register('currentPassword')} />
        </Field>
        <Field label="New password" error={errors.newPassword?.message}>
          <Input type={type} autoComplete="new-password" {...register('newPassword')} />
        </Field>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[0.9rem] font-semibold text-ink-soft">
          <input
            type="checkbox"
            className="size-5 accent-navy-800"
            checked={show}
            onChange={(e) => setShow(e.target.checked)}
          />
          Show passwords
        </label>
        {formError ? (
          <p
            role="alert"
            className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {formError}
          </p>
        ) : null}
        <Button type="submit" block loading={isSubmitting}>
          Change password
        </Button>
      </form>
    </section>
  );
}
