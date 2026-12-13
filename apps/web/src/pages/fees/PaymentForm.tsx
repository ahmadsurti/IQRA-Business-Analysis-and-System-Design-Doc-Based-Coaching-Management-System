import { zodResolver } from '@hookform/resolvers/zod';
import {
  type FeeStatement,
  formatDate,
  formatINR,
  type PaymentMode,
  paymentSchema,
  periodLabel,
  todayIST,
} from '@iqra/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Repeat2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { ApiError, api, applyFieldErrors, errorMessage, unwrap } from '@/lib/api';
import { cn, pluralize } from '@/lib/format';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import {
  Avatar,
  Button,
  ButtonLink,
  Field,
  Input,
  Money,
  MoneyInput,
  Segmented,
  Sheet,
  Textarea,
  useToast,
} from '@/ui';
import { previewAllocation, quickAmounts } from './allocationPreview';
import { invalidateMoney } from './feeQueries';

// The server also rejects a future date (422); checking here saves a round trip.
const formSchema = paymentSchema.refine((v) => v.paidOn <= todayIST(), {
  path: ['paidOn'],
  message: 'Payment date cannot be in the future',
});
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;

const MODES: { value: PaymentMode; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'bank', label: 'Bank' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];
const REFERENCE_LABEL: Record<PaymentMode, string> = {
  cash: 'Reference (optional)',
  upi: 'UPI reference (optional)',
  bank: 'Transaction reference (optional)',
  cheque: 'Cheque number (optional)',
  other: 'Reference (optional)',
};

/** What the money will settle, as the owner types. The server's answer is the truth afterwards. */
function AllocationPreview({ statement, amount }: { statement: FeeStatement; amount: number }) {
  const { items, advance } = previewAllocation(statement.lines, amount);
  return (
    <section
      aria-live="polite"
      aria-label="What this payment covers"
      className="mt-4 rounded-xl border border-leaf-100 bg-leaf-50 px-4 py-3.5"
    >
      <p className="eyebrow !text-leaf-700">This payment covers</p>
      <ul className="mt-2 space-y-1.5 text-[0.95rem] text-navy-900">
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: derived rows; two charges can share a label
          <li key={i} className="flex items-start gap-2">
            <Check size={18} className="mt-0.5 shrink-0 text-leaf-600" aria-hidden />
            <span>
              <strong>{item.label}</strong>{' '}
              {item.left === 0 ? (
                'paid in full'
              ) : (
                <>
                  part-paid, <Money paise={item.left} className="font-bold" /> still due
                </>
              )}
            </span>
          </li>
        ))}
        {advance > 0 ? (
          <li className="flex items-start gap-2">
            <Plus size={18} className="mt-0.5 shrink-0 text-leaf-600" aria-hidden />
            <span>
              <strong>
                Advance <Money paise={advance} />
              </strong>{' '}
              for months not yet billed
            </span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

/** The 30-second task: amount, date, mode, done. Submitting creates the receipt and opens it. */
export function PaymentForm({
  statement,
  onChangeStudent,
}: {
  statement: FeeStatement;
  onChangeStudent: () => void;
}) {
  const { student, summary } = statement;
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const today = todayIST();

  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      studentId: student.id,
      amount: undefined,
      paidOn: today,
      mode: 'cash',
      reference: '',
      note: '',
    },
  });
  const amount = watch('amount');
  const mode = watch('mode');
  const chips = useMemo(
    () => quickAmounts(statement.lines, summary.outstanding),
    [statement.lines, summary.outstanding],
  );

  // Leave without a warning once the payment is saved; navigating happens in an effect so the
  // guard has seen `createdId` first.
  useUnsavedGuard(isDirty && createdId === null);
  useEffect(() => {
    if (createdId) navigate(`/payments/${createdId}`);
  }, [createdId, navigate]);

  const create = useMutation({
    mutationFn: (values: FormOutput) => unwrap(api.payments.$post({ json: values })),
    onSuccess: async ({ payment }) => {
      // Awaited so the receipt page opens on the refreshed statement, not the one from before.
      await invalidateMoney(qc);
      toast.success(`Receipt ${payment.receiptNo} recorded.`);
      setCreatedId(payment.id);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.code === 'DUPLICATE_PAYMENT') {
        setDuplicate(e.message);
      } else if (!applyFieldErrors(e, setError)) {
        setFormError(errorMessage(e));
      }
    },
  });

  const owing = summary.outstanding > 0;
  const amountError = errors.amount
    ? amount == null
      ? 'Enter the amount received, for example 1500'
      : errors.amount.message
    : undefined;

  return (
    <>
      <section className="rise card card-pad" aria-label="Student">
        <div className="flex items-center gap-3">
          <Avatar name={student.name} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-xl font-bold text-navy-900">{student.name}</p>
            <p className="truncate text-[0.85rem] text-ink-soft">
              {student.admissionNo}
              {student.batches.length ? ` · ${student.batches.map((b) => b.name).join(', ')}` : ''}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onChangeStudent}>
            Change
          </Button>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
          <div>
            <dt className="eyebrow">Paid through</dt>
            <dd className="mt-1 font-display text-lg font-bold text-navy-900">
              {summary.paidThrough ? periodLabel(summary.paidThrough) : 'Nothing yet'}
            </dd>
          </div>
          <div>
            <dt className="eyebrow">{summary.advance > 0 && !owing ? 'Advance' : 'Outstanding'}</dt>
            <dd
              className={cn(
                'mt-1 font-display text-lg font-bold',
                owing ? 'text-pen-600' : 'text-leaf-600',
              )}
            >
              <Money paise={owing ? summary.outstanding : summary.advance} />
            </dd>
            {owing && summary.overdueMonths > 0 && summary.oldestOverdueOn ? (
              <dd className="text-[0.78rem] text-ink-soft">
                {pluralize(summary.overdueMonths, 'month')} overdue since{' '}
                {formatDate(summary.oldestOverdueOn)}
              </dd>
            ) : null}
          </div>
        </dl>
      </section>

      <form
        noValidate
        className="mt-5 space-y-5"
        onSubmit={handleSubmit((values) => {
          setFormError(null);
          create.mutate(values);
        })}
      >
        <input type="hidden" {...register('studentId')} />
        <div>
          <Field label="Amount received" required error={amountError}>
            <Controller
              control={control}
              name="amount"
              render={({ field }) => (
                <MoneyInput
                  value={field.value ?? null}
                  onChange={(v) => field.onChange(v ?? undefined)}
                  autoFocus
                />
              )}
            />
          </Field>
          {chips.length > 0 ? (
            <fieldset className="mt-2.5 flex min-w-0 flex-wrap gap-2">
              <legend className="sr-only">Quick amounts</legend>
              {chips.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={amount === c.amount}
                  onClick={() =>
                    setValue('amount', c.amount, { shouldDirty: true, shouldValidate: true })
                  }
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line-strong bg-card px-3.5 text-[0.85rem] font-bold text-navy-800 transition hover:bg-navy-50 aria-pressed:border-navy-800 aria-pressed:bg-navy-800 aria-pressed:text-white"
                >
                  {c.label}
                  <span className="num font-semibold opacity-80">{formatINR(c.amount)}</span>
                </button>
              ))}
            </fieldset>
          ) : null}
          {amount != null && amount > 0 ? (
            <AllocationPreview statement={statement} amount={amount} />
          ) : null}
        </div>

        <Field label="Paid on" required error={errors.paidOn?.message}>
          <Input type="date" max={today} {...register('paidOn')} />
        </Field>

        <div>
          <span className="label">Paid by</span>
          <Controller
            control={control}
            name="mode"
            render={({ field }) => (
              <Segmented
                label="Payment mode"
                options={MODES}
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </div>

        <Field
          label={REFERENCE_LABEL[mode]}
          error={errors.reference?.message}
          hint="Helps tell two payments of the same amount apart."
        >
          <Input autoComplete="off" {...register('reference')} />
        </Field>
        <Field label="Note (optional)" error={errors.note?.message}>
          <Textarea rows={2} {...register('note')} />
        </Field>

        {formError ? (
          <p
            role="alert"
            className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {formError}
          </p>
        ) : null}
        <Button type="submit" size="lg" block loading={create.isPending}>
          {amount != null && amount > 0 ? `Record ${formatINR(amount)} payment` : 'Record payment'}
        </Button>
      </form>

      {/* The server refuses an identical payment within a minute and offers no override. */}
      <Sheet
        open={duplicate !== null}
        onClose={() => setDuplicate(null)}
        title="Looks like a double entry"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDuplicate(null)} data-autofocus>
              Go back and edit
            </Button>
            <ButtonLink to={`/students/${student.id}?tab=fees`}>
              <Repeat2 size={18} aria-hidden /> See recent receipts
            </ButtonLink>
          </>
        }
      >
        <div className="space-y-3 text-ink-soft">
          <p className="font-semibold text-navy-900">{duplicate}</p>
          <p>
            Same student, amount, date and mode within the last minute: it was most likely recorded
            a moment ago. If this really is a second payment, add a different reference (a UPI or
            cheque number) or wait a minute, then record it again.
          </p>
        </div>
      </Sheet>
    </>
  );
}
