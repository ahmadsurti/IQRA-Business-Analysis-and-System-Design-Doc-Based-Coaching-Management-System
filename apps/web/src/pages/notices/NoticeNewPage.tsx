import { zodResolver } from '@hookform/resolvers/zod';
import { noticeSchema, todayIST } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, Check, User, Users } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { cn } from '@/lib/format';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { useBatches } from '@/pages/settings/queries';
import {
  Button,
  ButtonLink,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from '@/ui';
import { NoticeCard } from './NoticeCard';

type In = z.input<typeof noticeSchema>;
type Out = z.output<typeof noticeSchema>;

const TITLE_MAX = 100;
const BODY_MAX = 2000;

const AUDIENCES = [
  { value: 'all', title: 'Everyone', hint: 'All families', icon: Users },
  { value: 'batch', title: 'One batch', hint: 'Only that batch', icon: User },
] as const;

/** The request body. A batch id only travels with a batch notice, so switching back to "Everyone" cannot leak one. */
const noticePayload = (v: Out): In => ({
  ...v,
  batchId: v.audience === 'batch' ? v.batchId : null,
});

const Counter = ({ n, max }: { n: number; max: number }) => (
  <p
    className={cn(
      'mt-1 text-right text-[0.78rem] font-semibold tabular-nums',
      n >= max * 0.9 ? 'text-marigold-700' : 'text-ink-faint',
    )}
  >
    {n}/{max}
  </p>
);

/** /notices/new — owner and staff. Posting also alerts the families who turned notifications on (the server does that). */
export default function NoticeNewPage() {
  const formId = useId();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const batches = useBatches();
  const [formError, setFormError] = useState<string | null>(null);
  const [posted, setPosted] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<In, unknown, Out>({
    resolver: zodResolver(noticeSchema),
    defaultValues: {
      title: '',
      body: '',
      audience: 'all',
      batchId: '',
      pinned: false,
      expiresOn: '',
    },
  });
  const [title = '', body = '', audience, batchId, pinned] = watch([
    'title',
    'body',
    'audience',
    'batchId',
    'pinned',
  ]);
  const activeBatches = (batches.data ?? []).filter((b) => b.active);
  const audienceLabel =
    audience === 'batch'
      ? (activeBatches.find((b) => b.id === batchId)?.name ?? 'Choose a batch')
      : 'Everyone';

  // Navigate from an effect so the guard has already seen `posted` and lets the page go without a warning.
  useUnsavedGuard(isDirty && !posted);
  useEffect(() => {
    if (posted) navigate('/notices');
  }, [posted, navigate]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await unwrap(api.notices.$post({ json: noticePayload(values) }));
      for (const key of ['notices', 'dashboard']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(
        `Notice posted to ${audienceLabel === 'Everyone' ? 'everyone' : audienceLabel}.`,
      );
      setPosted(true);
    } catch (e) {
      if (!applyFieldErrors(e, setError)) setFormError(errorMessage(e));
    }
  });

  return (
    <>
      <PageHeader
        title="New notice"
        highlight="notice"
        crumbs={[
          { label: 'Home', to: '/' },
          { label: 'Notices', to: '/notices' },
        ]}
        subtitle="Write it once. Families see it in the app straight away."
      />
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <form id={formId} onSubmit={onSubmit} noValidate className="space-y-5">
          <Field label="Title" required error={errors.title?.message}>
            <Input
              autoComplete="off"
              maxLength={TITLE_MAX}
              placeholder="Holiday on Monday"
              {...register('title')}
            />
            <Counter n={title.length} max={TITLE_MAX} />
          </Field>

          <Field label="Message" required error={errors.body?.message}>
            <Textarea
              rows={6}
              maxLength={BODY_MAX}
              placeholder="Write what families need to know. Links starting with https:// become tappable."
              {...register('body')}
            />
            <Counter n={body.length} max={BODY_MAX} />
          </Field>

          <fieldset>
            <legend className="label">Who should see it?</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {AUDIENCES.map((a) => (
                <label
                  key={a.value}
                  className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-3.5 py-2 transition hover:bg-navy-50 has-checked:border-navy-800 has-checked:bg-navy-50 has-checked:ring-2 has-checked:ring-navy-800 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-marigold-500"
                >
                  <input
                    type="radio"
                    value={a.value}
                    className="peer sr-only"
                    {...register('audience')}
                  />
                  <span className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-line-strong text-white peer-checked:border-navy-800 peer-checked:bg-navy-800 [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100">
                    <Check size={12} strokeWidth={3} aria-hidden />
                  </span>
                  <a.icon size={20} className="shrink-0 text-navy-600" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[0.95rem] font-bold text-navy-900">{a.title}</span>
                    <span className="block text-[0.78rem] text-ink-soft">{a.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {audience === 'batch' ? (
            batches.isError ? (
              <ErrorState error={batches.error} onRetry={() => void batches.refetch()} />
            ) : (
              <Field
                label="Which batch?"
                required
                error={errors.batchId?.message}
                hint={
                  batches.isSuccess && activeBatches.length === 0
                    ? 'There are no active batches yet. Choose Everyone, or ask the owner to add a batch.'
                    : undefined
                }
              >
                <Select disabled={batches.isPending} {...register('batchId')}>
                  <option value="">
                    {batches.isPending ? 'Loading batches…' : 'Choose a batch…'}
                  </option>
                  {activeBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )
          ) : null}

          <div className="space-y-4 rounded-xl border border-line bg-paper-deep/50 p-4">
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-5 accent-navy-800"
                {...register('pinned')}
              />
              <span>
                <span className="block text-[0.95rem] font-bold text-navy-900">Pin to the top</span>
                <span className="block text-[0.8rem] text-ink-soft">
                  Keeps it above newer notices, for something people must not miss.
                </span>
              </span>
            </label>
            <Field
              label="Stop showing it to families after (optional)"
              error={errors.expiresOn?.message}
              hint="Leave empty to keep it until you delete it."
            >
              <Input type="date" min={todayIST()} {...register('expiresOn')} />
            </Field>
          </div>

          <p className="flex items-start gap-3 rounded-xl bg-marigold-50 p-4 text-[0.88rem] text-ink-soft">
            <BellRing size={20} className="mt-0.5 shrink-0 text-marigold-700" aria-hidden />
            <span>
              Families who turned on notifications are alerted as soon as you post. Everyone else
              will see the notice the next time they open IQRA.
            </span>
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

        <aside
          aria-label="Preview"
          className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-6 lg:self-start"
        >
          <p className="eyebrow mb-2">Preview · how families will see it</p>
          <NoticeCard
            notice={{
              title: title.trim() || 'Your title appears here',
              body: body.trim() || 'Your message appears here.',
              audience: audienceLabel,
              pinned: pinned === true,
              expired: false,
              byline: 'Just now',
            }}
          />
        </aside>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end lg:col-start-1">
          <ButtonLink to="/notices" variant="secondary" size="lg">
            Cancel
          </ButtonLink>
          <Button type="submit" form={formId} size="lg" loading={isSubmitting}>
            Post notice
          </Button>
        </div>
      </div>
    </>
  );
}
