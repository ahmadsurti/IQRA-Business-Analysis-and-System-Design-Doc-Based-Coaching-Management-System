import type { ComponentProps } from 'react';
import { useState } from 'react';
import { errorMessage } from '@/lib/api';
import { ConfirmDialog } from '@/ui';

/**
 * A ConfirmDialog that runs an async action. A failure (including the server's own explanation,
 * e.g. "At least one active owner must remain") shows inside the dialog, which stays open to retry.
 * Render it only while a choice is pending so each opening starts clean.
 */
export function ConfirmAction({
  message,
  onConfirm,
  ...rest
}: Omit<ComponentProps<typeof ConfirmDialog>, 'open' | 'loading' | 'onConfirm'> & {
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open
      {...rest}
      loading={busy}
      message={
        <>
          {message}
          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
            >
              {error}
            </p>
          ) : null}
        </>
      }
      onConfirm={async () => {
        setBusy(true);
        setError(null);
        try {
          await onConfirm();
        } catch (e) {
          setError(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
