import type { Credentials } from '@iqra/shared';
import { Check, Copy, MessageCircle, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { waLink, waMessages } from '@/lib/whatsapp';
import { Button, ExternalLink, Sheet, useToast } from '@/ui';

function CopyRow({
  label,
  value,
  mono,
  onCopied,
}: {
  label: string;
  value: string;
  mono?: boolean;
  onCopied: () => void;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <dt className="eyebrow">{label}</dt>
        <dd
          className={
            mono
              ? 'break-all font-mono text-2xl font-bold tracking-wider text-navy-900'
              : 'num break-all text-2xl font-bold text-navy-900'
          }
        >
          {value}
        </dd>
      </div>
      <Button
        variant="secondary"
        icon
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            onCopied();
          } catch {
            toast.error('Could not copy. Select the text and copy it by hand.');
          }
        }}
      >
        {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
      </Button>
    </div>
  );
}

/**
 * The only place a temporary password is ever shown. It lives in this component's props and
 * nowhere else (not the query cache, not storage, not the console). Closing it before it was
 * copied or shared asks first, because it cannot be shown again.
 */
export function CredentialsSheet({
  student,
  credentials,
  phone,
  instituteName,
  reset,
  onClose,
}: {
  student: string;
  credentials: Credentials;
  /** The guardian's number, so WhatsApp opens their chat. Without it the owner picks the chat. */
  phone: string | null;
  instituteName: string;
  /** True for a password reset, false for a brand-new login. */
  reset: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [kept, setKept] = useState(false); // copied or shared: the owner has it somewhere
  const [copiedBoth, setCopiedBoth] = useState(false);
  const { loginId, tempPassword } = credentials;

  const close = () => {
    if (
      kept ||
      window.confirm('This password will not be shown again. Close without copying or sharing it?')
    ) {
      onClose();
    }
  };

  const message = waMessages.credentials({
    student,
    loginId,
    tempPassword,
    institute: instituteName,
    url: window.location.origin,
  });

  return (
    <Sheet
      open
      onClose={close}
      title={reset ? 'New temporary password' : 'Login created'}
      footer={
        <Button onClick={close} variant={kept ? 'primary' : 'secondary'}>
          Done
        </Button>
      }
    >
      <p className="text-ink-soft">
        {reset ? (
          <>
            <strong className="text-navy-900">{student}</strong> was signed out everywhere and must
            choose a new password at their next sign-in.
          </>
        ) : (
          <>
            Give these to the family of <strong className="text-navy-900">{student}</strong>. They
            will be asked to choose their own password the first time they sign in.
          </>
        )}
      </p>

      <dl className="ruled mt-4 space-y-4 rounded-2xl border border-line py-4 pl-12 pr-3">
        <CopyRow label="Login ID" value={loginId} onCopied={() => setKept(true)} />
        <CopyRow
          label="Temporary password"
          value={tempPassword}
          mono
          onCopied={() => setKept(true)}
        />
      </dl>

      <p className="mt-4 flex gap-2.5 rounded-xl bg-marigold-50 px-3.5 py-3 text-sm text-ink-soft">
        <ShieldAlert className="mt-0.5 shrink-0 text-marigold-700" size={18} aria-hidden />
        <span>
          <strong className="text-navy-900">This password is shown only now.</strong> Copy it or
          send it before you close this. If it is lost, reset the password to make a new one.
        </span>
      </p>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Button
          variant="secondary"
          data-autofocus
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                `Login ID: ${loginId}\nTemporary password: ${tempPassword}`,
              );
              setKept(true);
              setCopiedBoth(true);
            } catch {
              toast.error('Could not copy. Select the text and copy it by hand.');
            }
          }}
        >
          {copiedBoth ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
          {copiedBoth ? 'Copied' : 'Copy both'}
        </Button>
        <ExternalLink
          variant="whatsapp"
          href={waLink(phone, message)}
          onClick={() => setKept(true)}
        >
          <MessageCircle size={18} aria-hidden /> Send on WhatsApp
        </ExternalLink>
      </div>
    </Sheet>
  );
}
