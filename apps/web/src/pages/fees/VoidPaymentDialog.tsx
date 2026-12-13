import { formatINR, type PaymentRecord, voidSchema } from '@iqra/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { ConfirmDialog, Field, Textarea, useToast } from '@/ui';
import { feeKeys, invalidateMoney } from './feeQueries';

/** Owner-only. A payment is never edited: voiding it (with a reason) re-opens the dues it had cleared. */
export function VoidPaymentDialog({
  payment,
  open,
  onClose,
}: {
  payment: PaymentRecord;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setReason('');
    setError(null);
    onClose();
  };

  const voidIt = useMutation({
    mutationFn: (text: string) =>
      unwrap(api.payments[':id'].void.$post({ param: { id: payment.id }, json: { reason: text } })),
    onSuccess: async (record) => {
      qc.setQueryData(feeKeys.payment(payment.id), record);
      await invalidateMoney(qc);
      toast.success(`Receipt ${record.receiptNo} voided. Its dues are open again.`);
      close();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = () => {
    const parsed = voidSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Give a short reason');
      return;
    }
    setError(null);
    voidIt.mutate(parsed.data.reason);
  };

  return (
    <ConfirmDialog
      open={open}
      onClose={close}
      onConfirm={submit}
      loading={voidIt.isPending}
      tone="danger"
      title={`Void receipt ${payment.receiptNo}?`}
      confirmLabel="Void payment"
      message={
        <div className="space-y-4">
          <p className="rounded-xl bg-pen-50 px-3.5 py-3 text-[0.9rem] font-semibold text-pen-700">
            This cannot be undone. {formatINR(payment.amount)} comes off {payment.studentName}'s
            account, the months it paid show as due again, and they return to the dues list. The
            receipt stays on record, marked VOID.
          </p>
          <Field
            label="Reason"
            required
            error={error ?? undefined}
            hint="Shown on the receipt. For example: entered twice, or wrong student."
          >
            <Textarea
              data-autofocus
              rows={3}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </div>
      }
    />
  );
}
