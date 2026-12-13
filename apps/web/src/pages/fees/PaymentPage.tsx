import { can, todayIST } from '@iqra/shared';
import { useQuery } from '@tanstack/react-query';
import { Ban, Download, FileQuestion, MessageCircle, Plus, Printer, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { ApiError, api, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { waLink, waMessages } from '@/lib/whatsapp';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  ExternalLink,
  PageHeader,
  Skeleton,
  useToast,
} from '@/ui';
import { feeKeys, useStatement } from './feeQueries';
import { useGuardian } from './guardian';
import { Receipt } from './Receipt';
import { coveredLabels, describeAllocation, receiptFileName } from './receiptFormat';
import { VoidPaymentDialog } from './VoidPaymentDialog';

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One receipt, for the owner and for the family it belongs to. Family users never see owner actions. */
export default function PaymentPage() {
  const { id = '' } = useParams();
  const { user, institute } = useSession();
  const isOwner = can(user.role, 'fees:manage');
  const toast = useToast();
  const [voidOpen, setVoidOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const query = useQuery({
    queryKey: feeKeys.payment(id),
    queryFn: () => unwrap(api.payments[':id'].$get({ param: { id } })),
    // Someone else's receipt and a missing one look the same (404); retrying cannot change that.
    retry: false,
  });
  const payment = query.data;
  const statement = useStatement(payment?.studentId);
  const guardian = useGuardian(payment?.studentId, isOwner);

  const status =
    statement.data && payment && !payment.voided
      ? {
          paidThrough: statement.data.summary.paidThrough,
          outstanding: statement.data.summary.outstanding,
          advance: statement.data.summary.advance,
          asOn: todayIST(),
        }
      : null;

  const download = async () => {
    if (!payment) return;
    setDownloading(true);
    try {
      // Loaded on demand so pdf-lib, fontkit and the fonts stay out of the main bundle.
      const { buildReceiptPdf } = await import('./receiptPdf');
      const bytes = await buildReceiptPdf({ payment, institute, status });
      saveBlob(
        new Blob([bytes as BlobPart], { type: 'application/pdf' }),
        receiptFileName(payment.receiptNo),
      );
    } catch {
      toast.error('Could not create the PDF. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const header = (
    <PageHeader
      title={payment ? `Receipt ${payment.receiptNo}` : 'Receipt'}
      highlight={payment?.receiptNo}
      crumbs={[{ label: 'Fees', to: '/fees' }]}
    />
  );

  if (query.isPending) {
    return (
      <>
        {header}
        <div className="mx-auto max-w-xl space-y-4" role="status" aria-label="Loading receipt">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-96 w-full rounded-(--radius-card)" />
        </div>
      </>
    );
  }
  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <>
        {header}
        <div className="mx-auto max-w-xl">
          {missing ? (
            <EmptyState
              icon={<FileQuestion size={26} />}
              title="Receipt not found"
              message="It may have been removed, or it belongs to a different student."
              action={<ButtonLink to="/fees">Back to fees</ButtonLink>}
            />
          ) : (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          )}
        </div>
      </>
    );
  }

  const shareUrl = statement.data
    ? waLink(
        guardian.phone,
        waMessages.receipt({
          parent: guardian.name,
          student: query.data.studentName,
          receiptNo: query.data.receiptNo,
          amount: query.data.amount,
          paidOn: query.data.paidOn,
          coveredLabels: coveredLabels(describeAllocation(query.data.allocation)),
          outstanding: statement.data.summary.outstanding,
          institute: institute.name,
        }),
      )
    : null;

  return (
    <>
      <div className="no-print">{header}</div>
      <div className="mx-auto max-w-xl">
        <div className="no-print mb-4 flex flex-wrap gap-2">
          {isOwner && !query.data.voided ? (
            shareUrl ? (
              <ExternalLink href={shareUrl} variant="whatsapp" className="w-full sm:w-auto">
                <MessageCircle size={18} aria-hidden /> Share on WhatsApp
              </ExternalLink>
            ) : (
              <Button
                variant="whatsapp"
                className="w-full sm:w-auto"
                disabled
                loading={statement.isPending}
              >
                <MessageCircle size={18} aria-hidden /> Share on WhatsApp
              </Button>
            )
          ) : null}
          <Button
            variant="secondary"
            className="flex-1 whitespace-nowrap sm:flex-none"
            onClick={() => void download()}
            loading={downloading}
          >
            <Download size={18} aria-hidden /> Download PDF
          </Button>
          <Button
            variant="secondary"
            className="flex-1 sm:flex-none"
            onClick={() => window.print()}
          >
            <Printer size={18} aria-hidden /> Print
          </Button>
        </div>
        {isOwner && !query.data.voided && statement.isError ? (
          <p role="alert" className="no-print mb-4 text-[0.85rem] font-semibold text-pen-700">
            Could not load the account balance, so WhatsApp sharing is paused.{' '}
            <button type="button" className="underline" onClick={() => void statement.refetch()}>
              Try again
            </button>
          </p>
        ) : null}

        <Receipt payment={query.data} institute={institute} status={status} />

        <nav aria-label="Next steps" className="no-print mt-6 flex flex-wrap gap-2">
          {isOwner ? (
            <>
              <ButtonLink
                to={`/fees/pay?student=${query.data.studentId}`}
                variant={query.data.voided ? 'accent' : 'secondary'}
              >
                <Plus size={18} aria-hidden />
                {query.data.voided ? 'Record the correct payment' : 'Record another payment'}
              </ButtonLink>
              <ButtonLink to={`/students/${query.data.studentId}?tab=fees`} variant="ghost">
                <UserRound size={18} aria-hidden /> {query.data.studentName}'s fees
              </ButtonLink>
            </>
          ) : (
            <ButtonLink to="/fees" variant="secondary">
              Back to fees
            </ButtonLink>
          )}
          {isOwner && !query.data.voided ? (
            <Button variant="soft-danger" className="ml-auto" onClick={() => setVoidOpen(true)}>
              <Ban size={18} aria-hidden /> Void payment
            </Button>
          ) : null}
        </nav>
      </div>
      {isOwner ? (
        <VoidPaymentDialog
          payment={query.data}
          open={voidOpen}
          onClose={() => setVoidOpen(false)}
        />
      ) : null}
    </>
  );
}
