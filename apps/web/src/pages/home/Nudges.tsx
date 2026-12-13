import { BellRing, Smartphone } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useInstall } from '@/lib/pwa';
import { usePush } from '@/pages/account/usePush';
import { Button, ButtonLink } from '@/ui';

/** "Not now" is remembered on this device, so a nudge never nags twice. */
function useDismissed(key: string) {
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(key) === '1');
  const dismiss = () => {
    localStorage.setItem(key, '1');
    setDismissed(true);
  };
  return [dismissed, dismiss] as const;
}

function Nudge({
  icon,
  title,
  children,
  action,
  onDismiss,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action: ReactNode;
  onDismiss: () => void;
}) {
  return (
    <aside className="rise rounded-(--radius-card) border border-marigold-300 bg-marigold-50 p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marigold-100 text-marigold-700">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="font-display text-lg font-bold text-navy-900">{title}</p>
          <p className="mt-0.5 text-[0.9rem] text-ink-soft">{children}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 pl-[3.25rem]">
        {action}
        <Button variant="ghost" onClick={onDismiss}>
          Not now
        </Button>
      </div>
    </aside>
  );
}

/** Phones only, and only until installed: a computer works fine in the browser. */
export function InstallNudge() {
  const { installed, canPrompt, platform, install } = useInstall();
  const [dismissed, dismiss] = useDismissed('iqra.nudge.install');
  if (installed || dismissed || platform === 'desktop') return null;
  return (
    <Nudge
      icon={<Smartphone size={20} aria-hidden />}
      title="Add IQRA to your home screen"
      onDismiss={dismiss}
      action={
        canPrompt ? (
          <Button
            onClick={async () => {
              if (await install()) dismiss();
            }}
          >
            Add to home screen
          </Button>
        ) : (
          <ButtonLink to="/install">Show me how</ButtonLink>
        )
      }
    >
      Open it in one tap, like any other app.
      {platform === 'ios' ? ' On iPhone this is also what lets alerts work.' : ''}
    </Nudge>
  );
}

/** Shown only when alerts can be turned on right now (supported, set up, not blocked, not already on). */
export function PushNudge() {
  const { status, enable } = usePush();
  const [dismissed, dismiss] = useDismissed('iqra.nudge.push');
  if (status.data !== 'off' || dismissed) return null;
  return (
    <Nudge
      icon={<BellRing size={20} aria-hidden />}
      title="Turn on notifications"
      onDismiss={dismiss}
      action={
        <Button loading={enable.isPending} onClick={() => enable.mutate()}>
          Turn on
        </Button>
      }
    >
      Hear straight away when a fee is received, a result is published, or your child is marked
      absent.
    </Nudge>
  );
}
