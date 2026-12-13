import { LogOut } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useLogout, useSession } from '@/lib/auth';
import { isStandalone } from '@/lib/pwa';
import { stagger } from '@/pages/home/stagger';
import { InstallGuide } from '@/pages/public/InstallGuide';
import { Avatar, Badge, Button, PageHeader } from '@/ui';
import { NotificationsCard } from './NotificationsCard';
import { PasswordCard } from './PasswordCard';

const ROLE_LABEL = { owner: 'Owner', staff: 'Staff', family: 'Student / parent' } as const;

function ProfileCard() {
  const { user, institute, students } = useSession();
  const rows: [string, string][] = [
    ['Login ID', user.loginId.toUpperCase()],
    ['Institute', institute.name],
  ];
  if (user.role === 'family' && students.length > 0) {
    rows.push([
      students.length === 1 ? 'Student' : 'Students',
      students.map((s) => s.name).join(', '),
    ]);
  }
  return (
    <section aria-label="Your profile" className="card card-pad rise" style={stagger(0)}>
      <div className="flex items-center gap-4">
        <Avatar name={user.name} size="lg" />
        <div className="min-w-0">
          <h2 className="truncate font-display text-xl font-bold text-navy-900">{user.name}</h2>
          <Badge tone="info" className="mt-1.5">
            {ROLE_LABEL[user.role]}
          </Badge>
        </div>
      </div>
      <dl className="mt-4 divide-y divide-line border-t border-line">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt className="eyebrow shrink-0">{label}</dt>
            <dd className="min-w-0 break-words text-right text-[0.95rem] font-semibold text-navy-900">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** /account for every role: who you are, your password, this device's notifications, installing, signing out. */
export default function AccountPage() {
  const { institute } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        title="Your account"
        highlight="account"
        crumbs={[{ label: 'Home', to: '/' }]}
        subtitle="Your login, password and how IQRA reaches you."
      />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <ProfileCard />
          <NotificationsCard />
        </div>
        <PasswordCard />
      </div>

      <section aria-labelledby="install-h" className="rise mt-8" style={stagger(4)}>
        <h2 id="install-h" className="font-display text-xl font-bold text-navy-900">
          Install the app
        </h2>
        <p className="mb-3 mt-1 text-[0.9rem] text-ink-soft">
          Put IQRA on your home screen to open it like any other app.
        </p>
        <InstallGuide />
      </section>

      <div className="mt-8 flex flex-col items-center gap-4 border-t border-line pt-6">
        <Button
          variant="soft-danger"
          size="lg"
          className="w-full sm:w-auto"
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          <LogOut size={18} aria-hidden /> Sign out
        </Button>
        <p className="text-center text-[0.78rem] text-ink-faint">
          IQRA · {institute.name} · {isStandalone() ? 'Installed app' : 'Web browser'}
          {import.meta.env.DEV ? ' · development build' : ''}
        </p>
      </div>
    </>
  );
}
