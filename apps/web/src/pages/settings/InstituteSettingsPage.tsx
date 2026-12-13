import { zodResolver } from '@hookform/resolvers/zod';
import { type InstituteInfo, instituteSchema } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { ME_KEY, useSession } from '@/lib/auth';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import {
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  SectionTitle,
  Select,
  Textarea,
  useToast,
} from '@/ui';
import { admissionNoPreview, ordinal, receiptNoPreview } from './numberFormats';
import { stagger } from './stagger';

type FormIn = z.input<typeof instituteSchema>;
type FormOut = z.output<typeof instituteSchema>;

const toForm = (i: InstituteInfo): FormIn => ({
  name: i.name,
  tagline: i.tagline ?? '',
  phone: i.phone ?? '',
  address: i.address ?? '',
  receiptPrefix: i.receiptPrefix,
  admissionPrefix: i.admissionPrefix,
  feeDueDay: i.feeDueDay,
  upiId: i.upiId ?? '',
});

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

function NumberPreview({ label, value, index }: { label: string; value: string; index: number }) {
  return (
    <div
      style={stagger(index)}
      className="ruled rise rounded-2xl border border-line py-3 pl-12 pr-4 shadow-(--shadow-card)"
    >
      <p className="eyebrow">{label}</p>
      <p className="num mt-0.5 break-all text-3xl font-black text-navy-900">{value}</p>
    </div>
  );
}

export default function InstituteSettingsPage() {
  const { institute } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(instituteSchema),
    defaultValues: toForm(institute),
    mode: 'onTouched',
  });

  useUnsavedGuard(isDirty);
  // Leave only after the form has re-rendered as clean, or the unsaved-changes guard would block this.
  useEffect(() => {
    if (saved) navigate('/settings');
  }, [saved, navigate]);

  const [receiptPrefix = '', admissionPrefix = ''] = watch(['receiptPrefix', 'admissionPrefix']);
  const preview = (build: (prefix: string) => string, prefix: string) =>
    prefix.trim() ? build(prefix) : '—';

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const next = await unwrap(api.institute.$put({ json: values }));
      reset(toForm(next));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ME_KEY }),
        qc.invalidateQueries({ queryKey: ['institute'] }),
      ]);
      toast.success('Institute details saved.');
      setSaved(true);
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <>
      <PageHeader
        title="Institute details"
        highlight="details"
        crumbs={[{ label: 'Settings', to: '/settings' }]}
        subtitle="How your centre appears in the app, on receipts and in WhatsApp messages."
      />
      <form onSubmit={onSubmit} noValidate className="max-w-3xl space-y-5">
        <Card className="rise">
          <SectionTitle>About your centre</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Institute name"
              required
              error={errors.name?.message}
              className="sm:col-span-2"
            >
              <Input autoComplete="organization" {...register('name')} />
            </Field>
            <Field
              label="Tagline"
              error={errors.tagline?.message}
              hint="One line under the name on the welcome page."
              className="sm:col-span-2"
            >
              <Input {...register('tagline')} />
            </Field>
            <Field
              label="Phone number"
              error={errors.phone?.message}
              hint="Shown at the bottom of every screen, so families can tap to call."
            >
              <Input
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="98765 43210"
                {...register('phone')}
              />
            </Field>
            <Field
              label="UPI ID"
              error={errors.upiId?.message}
              hint="Added to fee reminders so parents can pay directly."
            >
              <Input
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="name@bank"
                {...register('upiId')}
              />
            </Field>
            <Field label="Address" error={errors.address?.message} className="sm:col-span-2">
              <Textarea rows={2} autoComplete="street-address" {...register('address')} />
            </Field>
          </div>
        </Card>

        <Card className="rise" style={stagger(1)}>
          <SectionTitle>Numbers &amp; fee due day</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Receipt prefix"
              required
              error={errors.receiptPrefix?.message}
              hint="2–8 letters or digits."
            >
              <Input
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={8}
                {...register('receiptPrefix')}
              />
            </Field>
            <Field
              label="Admission prefix"
              required
              error={errors.admissionPrefix?.message}
              hint="2–4 letters. Also the start of every family’s login ID."
            >
              <Input
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={4}
                {...register('admissionPrefix')}
              />
            </Field>
            <NumberPreview
              label="A receipt will look like"
              value={preview(receiptNoPreview, receiptPrefix)}
              index={2}
            />
            <NumberPreview
              label="An admission number will look like"
              value={preview(admissionNoPreview, admissionPrefix)}
              index={3}
            />
            <Field
              label="Monthly fee due on"
              error={errors.feeDueDay?.message}
              hint="A month’s fee counts as overdue the day after this date."
              className="sm:col-span-2 sm:max-w-xs"
            >
              <Select {...register('feeDueDay', { valueAsNumber: true })}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {ordinal(d)} of every month
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>

        <aside
          className="rise flex gap-3 rounded-(--radius-card) border border-marigold-300 bg-marigold-50 p-4"
          style={stagger(2)}
        >
          <Info className="mt-0.5 shrink-0 text-marigold-700" size={20} aria-hidden />
          <div className="text-[0.9rem] text-ink-soft">
            <p className="font-bold text-navy-900">Some changes only apply from now on</p>
            <ul className="mt-1.5 list-disc space-y-1 pl-5">
              <li>
                <strong className="font-semibold text-ink">Prefixes</strong> are used for numbers
                issued after you save. Receipts and admission numbers that already exist keep the
                number they were given.
              </li>
              <li>
                <strong className="font-semibold text-ink">Fee due day</strong> is used for monthly
                fees created from now on (a new student, or a fee change). Fees already on a
                student’s account keep their due date.
              </li>
              <li>Name, phone, address and UPI ID update everywhere straight away.</li>
            </ul>
          </div>
        </aside>

        {formError ? (
          <p
            role="alert"
            className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {formError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" loading={isSubmitting} disabled={!isDirty}>
            Save changes
          </Button>
          {isDirty ? (
            <Button variant="ghost" size="lg" onClick={() => reset()} disabled={isSubmitting}>
              Discard changes
            </Button>
          ) : (
            <span className="text-sm text-ink-faint">No changes to save.</span>
          )}
        </div>
      </form>
    </>
  );
}
