import type { Credentials } from '@iqra/shared';
import { Check, Copy, MessageCircle, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { waLink } from '@/lib/whatsapp';
import { Button, ExternalLink, Sheet, useToast } from '@/ui';

/**
 * The only place a temporary password is ever shown. It lives in this component's props and nowhere
 * else (not the query cache, not storage, not the console), and closing without copying asks first.
 */
export function CredentialsSheet({
  name,
  credentials,
  instituteName,
  reset,
  onClose,
}: {
  name: string;
  credentials: Credentials;
  instituteName: string;
  /** True for a password reset, false for a brand-new login. */
  reset: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const [kept, setKept] = useState(false); // copied or shared: the owner has it somewhere
  const [copied, setCopied] = useState(false);
  const { loginId, tempPassword } = credentials;

  const message = `Hello ${name}, your ${instituteName} login is ready.\nApp: ${window.location.origin}\nLogin ID: ${loginId}\nTemporary password: ${tempPassword}\nYou will be asked to choose your own password when you first sign in.`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `Login ID: ${loginId}\nTemporary password: ${tempPassword}`,
      );
      setKept(true);
      setCopied(true);
    } catch {
      toast.error('Could not copy. Select the password and copy it by hand.');
    }
  };

  const close = () => {
    if (
      kept ||
      window.confirm('This password will not be shown again. Close without copying or sharing it?')
    ) {
      onClose();
    }
  };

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
            <strong className="text-navy-900">{name}</strong> has been signed out everywhere and
            must choose a new password at their next sign-in.
          </>
        ) : (
          <>
            <strong className="text-navy-900">{name}</strong> can sign in with these details and
            will be asked to choose their own password.
          </>
        )}
      </p>

      <dl className="ruled mt-4 rounded-2xl border border-line py-4 pl-12 pr-4">
        <dt className="eyebrow">Login ID</dt>
        <dd className="num break-all text-2xl font-bold text-navy-900">{loginId}</dd>
        <dt className="eyebrow mt-3">Temporary password</dt>
        <dd className="break-all font-mono text-2xl font-bold tracking-wider text-navy-900">
          {tempPassword}
        </dd>
      </dl>

      <p className="mt-4 flex gap-2.5 rounded-xl bg-marigold-50 px-3.5 py-3 text-sm text-ink-soft">
        <ShieldAlert className="mt-0.5 shrink-0 text-marigold-700" size={18} aria-hidden />
        <span>
          <strong className="text-navy-900">Shown only once.</strong> Copy or send it now. If it is
          lost, use Reset password to make a new one.
        </span>
      </p>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Button variant="secondary" onClick={copy} data-autofocus>
          {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
          {copied ? 'Copied' : 'Copy details'}
        </Button>
        <ExternalLink
          variant="whatsapp"
          href={waLink(loginId, message)}
          onClick={() => setKept(true)}
        >
          <MessageCircle size={18} aria-hidden /> Send on WhatsApp
        </ExternalLink>
      </div>
    </Sheet>
  );
}
