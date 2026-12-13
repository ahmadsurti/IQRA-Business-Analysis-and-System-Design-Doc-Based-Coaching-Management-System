import { Bell, BellOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { isStandalone, platform } from '@/lib/pwa';
import { stagger } from '@/pages/home/stagger';
import { Badge, Button, ErrorState, Skeleton } from '@/ui';
import { usePush } from './usePush';

/** Where the browser keeps the "blocked" switch: the person has to flip it there, the app cannot. */
function unblockSteps(): string {
  switch (platform()) {
    case 'ios':
      return 'Open the Settings app, tap Notifications, find IQRA and switch on Allow Notifications.';
    case 'android':
      return 'Tap the lock or settings icon next to the address bar, choose Permissions, then Notifications, and set it to Allow.';
    default:
      return 'Click the lock icon at the left of the address bar, open Site settings, and set Notifications to Allow.';
  }
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5 text-[0.93rem] text-ink-soft">
      <p className="font-bold text-navy-900">{title}</p>
      {children}
    </div>
  );
}

/** Alerts for this device: fee receipts, absences, results, notices. Each phone or computer is switched on separately. */
export function NotificationsCard() {
  const { status, enable, disable } = usePush();
  const s = status.data;

  let badge: ReactNode = null;
  let body: ReactNode;
  if (status.isPending) {
    body = (
      <div className="space-y-2" role="status" aria-label="Checking notifications">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-11 w-44" />
      </div>
    );
  } else if (status.isError) {
    body = <ErrorState error={status.error} onRetry={() => void status.refetch()} />;
  } else if (s === 'on') {
    badge = (
      <Badge tone="good">
        <Bell size={12} aria-hidden /> On
      </Badge>
    );
    body = (
      <>
        <Message title="This device gets alerts">
          <p>You will hear about receipts, absences, results and notices as soon as they happen.</p>
        </Message>
        <Button variant="secondary" loading={disable.isPending} onClick={() => disable.mutate()}>
          <BellOff size={18} aria-hidden /> Turn off
        </Button>
      </>
    );
  } else if (s === 'off') {
    badge = (
      <Badge tone="neutral">
        <BellOff size={12} aria-hidden /> Off
      </Badge>
    );
    body = (
      <>
        <Message title="Know straight away">
          <p>
            Get an alert when a payment is received, a result is published, or a notice is posted.
            You can turn it off again any time.
          </p>
        </Message>
        <Button loading={enable.isPending} onClick={() => enable.mutate()}>
          <Bell size={18} aria-hidden /> Turn on notifications
        </Button>
      </>
    );
  } else if (s === 'denied') {
    badge = (
      <Badge tone="bad">
        <BellOff size={12} aria-hidden /> Blocked
      </Badge>
    );
    body = (
      <Message title="Notifications are blocked in your browser settings">
        <p>{unblockSteps()}</p>
        <p>Then come back to this page. Everything still shows inside IQRA meanwhile.</p>
      </Message>
    );
  } else if (s === 'unconfigured') {
    body = (
      <Message title="Alerts are not set up yet">
        <p>
          The institute has not switched on alerts for this app. Everything still shows inside IQRA.
        </p>
      </Message>
    );
  } else if (platform() === 'ios' && !isStandalone()) {
    body = (
      <Message title="On iPhone, add IQRA to your Home Screen first">
        <p>
          iPhones only allow alerts for apps on the Home Screen (iOS 16.4 or newer). Follow the
          steps under “Install the app” below, open IQRA from the Home Screen, then return here.
        </p>
      </Message>
    );
  } else {
    body = (
      <Message title="This browser cannot show alerts">
        <p>
          You will still see everything inside IQRA. Chrome on Android or a computer can show
          alerts.
        </p>
      </Message>
    );
  }

  return (
    <section aria-labelledby="notif-h" className="card card-pad rise" style={stagger(2)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="notif-h" className="font-display text-xl font-bold text-navy-900">
          Notifications
        </h2>
        {badge}
      </div>
      <div className="space-y-4">{body}</div>
      <p className="mt-4 text-[0.78rem] text-ink-faint">This setting is for this device only.</p>
    </section>
  );
}
