import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { ME_KEY, useLogout, useSession } from '@/lib/auth';
import { Brand } from '@/pages/public/PublicFrame';
import { Button, Field, Input, useToast } from '@/ui';

type Values = z.infer<typeof changePasswordSchema>;

/** Shown full-screen right after a temporary password is used (and reachable from Account for voluntary changes). */
export default function ChangePasswordPage() {
  const { user, institute } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const logout = useLogout();
  const [formError, setFormError] = useState<string | null>(null);
  const forced = user.mustChangePassword;
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  if (!forced) return <Navigate to="/account" replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await unwrap(api.auth['change-password'].$post({ json: values }));
      await qc.invalidateQueries({ queryKey: ME_KEY });
      toast.success('Password updated. You are all set.');
      navigate('/', { replace: true });
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <Brand name={institute.name} />
      <div className="rise card card-pad mt-8">
        <span className="grid size-11 place-items-center rounded-xl bg-marigold-100 text-marigold-700">
          <ShieldCheck />
        </span>
        <h1 className="mt-3 font-display text-3xl font-black text-navy-900">
          Choose your own <span className="highlight">password</span>
        </h1>
        <p className="mt-2 text-sm text-ink-soft">
          The password you were given is temporary. Pick one only you know — at least 8 characters.
        </p>
        <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
          <Field label="Temporary password" error={errors.currentPassword?.message}>
            <Input
              type="password"
              autoComplete="current-password"
              autoFocus
              {...register('currentPassword')}
            />
          </Field>
          <Field label="New password" error={errors.newPassword?.message}>
            <Input type="password" autoComplete="new-password" {...register('newPassword')} />
          </Field>
          {formError ? (
            <p
              role="alert"
              className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
            >
              {formError}
            </p>
          ) : null}
          <Button type="submit" size="lg" block loading={isSubmitting}>
            Save and continue
          </Button>
        </form>
        <button
          type="button"
          className="mt-4 w-full text-center text-sm font-bold text-ink-soft hover:text-navy-800"
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          Not you? Sign out
        </button>
      </div>
    </div>
  );
}
