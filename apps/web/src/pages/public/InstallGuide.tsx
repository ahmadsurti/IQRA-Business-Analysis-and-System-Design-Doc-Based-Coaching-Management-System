import {
  CheckCircle2,
  Download,
  MonitorSmartphone,
  Share,
  Smartphone,
  SquarePlus,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/format';
import { useInstall } from '@/lib/pwa';
import { Button, ExternalLink } from '@/ui';
import { useApkAvailable } from './usePublicInstitute';

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="num grid size-6 shrink-0 place-items-center rounded-full bg-navy-900 text-xs font-bold text-white">
        {n}
      </span>
      <span className="pt-px">{children}</span>
    </li>
  );
}

function Panel({
  title,
  icon,
  mine,
  children,
}: {
  title: string;
  icon: ReactNode;
  mine: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={cn('card card-pad relative', mine && 'ring-2 ring-marigold-400')}
      aria-label={title}
    >
      {mine ? (
        <span className="stamp stamp-good absolute -top-3 right-4 bg-paper">Your device</span>
      ) : null}
      <div className="mb-3 flex items-center gap-2.5 font-display text-lg font-bold text-navy-900">
        <span className="grid size-9 place-items-center rounded-xl bg-navy-50 text-navy-700">
          {icon}
        </span>
        {title}
      </div>
      {children}
    </section>
  );
}

/** How to put IQRA on a home screen: Android (install prompt or APK), iPhone (Add to Home Screen), computers. */
export function InstallGuide({ className }: { className?: string }) {
  const { canPrompt, installed, platform, install } = useInstall();
  const apk = useApkAvailable();

  if (installed) {
    return (
      <div className="card card-pad flex items-center gap-3 text-leaf-700">
        <CheckCircle2 aria-hidden />
        <p className="font-semibold">You're already using the installed app. Nothing more to do.</p>
      </div>
    );
  }

  const android = (
    <Panel
      key="android"
      title="Android phone"
      icon={<Smartphone size={20} />}
      mine={platform === 'android'}
    >
      <ol className="space-y-2.5 text-[0.95rem] text-ink-soft">
        <Step n={1}>
          Open this page in <b className="text-navy-900">Chrome</b>.
        </Step>
        <Step n={2}>
          {canPrompt ? (
            <>Tap the button below.</>
          ) : (
            <>
              Tap the <b className="text-navy-900">⋮ menu</b>, then{' '}
              <b className="text-navy-900">Install app</b> (or Add to Home screen).
            </>
          )}
        </Step>
        <Step n={3}>Open IQRA from your home screen and sign in.</Step>
      </ol>
      {canPrompt ? (
        <Button className="mt-4" block size="lg" onClick={() => void install()}>
          <Download size={18} /> Install IQRA
        </Button>
      ) : null}
      <div className="mt-4 border-t border-line pt-3 text-sm text-ink-soft">
        {apk ? (
          <>
            Prefer a file?{' '}
            <ExternalLink
              variant="ghost"
              size="sm"
              href="/downloads/iqra.apk"
              download
              target="_self"
              className="-ml-2"
            >
              <Download size={16} /> Download the APK
            </ExternalLink>
            <span className="mt-1 block text-xs text-ink-faint">
              Your phone may ask to allow installs from this browser — that's expected.
            </span>
          </>
        ) : (
          <span className="text-ink-faint">
            The installable APK file is coming soon. The steps above work today.
          </span>
        )}
      </div>
    </Panel>
  );

  const iphone = (
    <Panel key="ios" title="iPhone" icon={<Smartphone size={20} />} mine={platform === 'ios'}>
      <ol className="space-y-2.5 text-[0.95rem] text-ink-soft">
        <Step n={1}>
          Open this page in <b className="text-navy-900">Safari</b> (other browsers can't install
          apps on iPhone).
        </Step>
        <Step n={2}>
          Tap the{' '}
          <b className="inline-flex items-center gap-1 text-navy-900">
            <Share size={15} aria-hidden /> Share
          </b>{' '}
          button.
        </Step>
        <Step n={3}>
          Choose{' '}
          <b className="inline-flex items-center gap-1 text-navy-900">
            <SquarePlus size={15} aria-hidden /> Add to Home Screen
          </b>
          , then <b className="text-navy-900">Add</b>.
        </Step>
      </ol>
      <p className="mt-3 text-xs text-ink-faint">
        Notifications on iPhone work only after it is added to the Home Screen (iOS 16.4 or newer).
      </p>
    </Panel>
  );

  const desktop = (
    <Panel
      key="desktop"
      title="Computer"
      icon={<MonitorSmartphone size={20} />}
      mine={platform === 'desktop'}
    >
      <p className="text-[0.95rem] text-ink-soft">
        Open this page in Chrome or Edge and click the <b className="text-navy-900">install icon</b>{' '}
        at the right of the address bar. Or just keep using it in the browser — it works the same.
      </p>
      {canPrompt ? (
        <Button className="mt-4" variant="secondary" onClick={() => void install()}>
          <Download size={18} /> Install on this computer
        </Button>
      ) : null}
    </Panel>
  );

  const order = {
    android: [android, iphone, desktop],
    ios: [iphone, android, desktop],
    desktop: [desktop, android, iphone],
  }[platform];
  return <div className={cn('grid gap-4 md:grid-cols-3', className)}>{order}</div>;
}
