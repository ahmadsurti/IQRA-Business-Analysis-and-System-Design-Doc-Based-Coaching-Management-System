import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import type { z } from 'zod';
import { api, errorMessage, unwrap } from '@/lib/api';
import { ME_KEY, Splash, useMe } from '@/lib/auth';
import { Button, Field, Input } from '@/ui';
import { PublicFrame } from './PublicFrame';

type Values = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { data: me, isLoading } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const [show, setShow] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(loginSchema),
    defaultValues: { loginId: '', password: '' },
  });

  if (isLoading) return <Splash />;
  if (me) return <Navigate to={me.user.mustChangePassword ? '/change-password' : from} replace />;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await unwrap(api.auth.login.$post({ json: values }));
      await qc.invalidateQueries({ queryKey: ME_KEY });
      navigate(from, { replace: true });
    } catch (e) {
      setFormError(errorMessage(e));
    }
  });

  return (
    <PublicFrame>
      <div className="rise ruled mt-4 rounded-(--radius-card) border border-line p-6 pl-12 shadow-(--shadow-card) sm:p-8 sm:pl-16">
        <p className="eyebrow">Welcome back</p>
        <h1 className="mt-1 font-display text-4xl font-black text-navy-900">
          Sign <span className="highlight">in</span>
        </h1>
        <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
          <Field
            label="Admission no. or mobile number"
            error={errors.loginId?.message}
            hint="Students & parents: the admission number on your receipt, like IQ0042. Staff: your mobile number."
          >
            <Input
              autoComplete="username"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              autoFocus
              {...register('loginId')}
            />
          </Field>
          <Field label="Password" error={errors.password?.message}>
            <div className="relative">
              <Input
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                className="pr-12"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute inset-y-0 right-1 grid w-11 place-items-center rounded-lg text-ink-soft hover:text-navy-800"
                aria-label={show ? 'Hide password' : 'Show password'}
                aria-pressed={show}
              >
                {show ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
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
            Sign in
          </Button>
        </form>
        <p className="mt-5 text-sm text-ink-soft">
          Forgot your password? Ask the institute office — they will give you a new temporary one.
        </p>
      </div>
      <p className="mt-5 text-center text-sm text-ink-soft">
        New phone?{' '}
        <Link to="/install" className="font-bold text-navy-700 underline underline-offset-2">
          Install the app
        </Link>
      </p>
    </PublicFrame>
  );
}
