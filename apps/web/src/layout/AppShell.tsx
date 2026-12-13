import { useRegisterSW } from 'virtual:pwa-register/react';
import { Download, LogOut, MoreHorizontal, UserCircle, WifiOff } from 'lucide-react';
import { type ReactNode, Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { ActiveStudentProvider, useActiveStudent, useLogout, useSession } from '@/lib/auth';
import { cn } from '@/lib/format';
import { Avatar, Sheet, Skeleton, useToast } from '@/ui';
import { NAV, type NavItem } from './nav';

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Shows a "Refresh" toast when a new version has been deployed. */
function PwaUpdater() {
  const toast = useToast();
  const { needRefresh, updateServiceWorker } = useRegisterSW({ onRegisterError: () => {} });
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (needRefresh[0] && !shown) {
      setShown(true);
      toast.info('A new version of IQRA is ready.', {
        label: 'Refresh',
        run: () => void updateServiceWorker(true),
      });
    }
  }, [needRefresh, shown, toast, updateServiceWorker]);
  return null;
}

function Logo({ name }: { name: string }) {
  return (
    <Link to="/" className="flex min-w-0 items-center gap-2.5" aria-label={`${name} home`}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-navy-900 font-display text-lg font-black text-marigold-300">
        ا
      </span>
      <span className="truncate font-display text-lg font-extrabold leading-none text-navy-900">
        {name}
      </span>
    </Link>
  );
}

function SideLink({ item }: { item: NavItem }) {
  return (
    <NavLink to={item.to} end={item.to === '/'} className="nav-link">
      <item.icon size={20} aria-hidden />
      {item.label}
    </NavLink>
  );
}

function ChildSwitcher() {
  const { students, active, setActiveId } = useActiveStudent();
  if (students.length < 2) return null;
  return (
    <div className="mb-4 flex gap-2 overflow-x-auto" role="tablist" aria-label="Choose child">
      {students.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === active?.id}
          onClick={() => setActiveId(s.id)}
          className={cn(
            'flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-bold transition',
            s.id === active?.id
              ? 'border-navy-800 bg-navy-800 text-white'
              : 'border-line-strong bg-card text-navy-800',
          )}
        >
          <Avatar name={s.name} size="sm" />
          {s.name.split(' ')[0]}
        </button>
      ))}
    </div>
  );
}

function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useSession();
  const logout = useLogout();
  const navigate = useNavigate();
  const roleLabel = { owner: 'Owner', staff: 'Staff', family: 'Student / Parent' }[user.role];
  return (
    <Sheet open={open} onClose={onClose} title="Your account">
      <div className="mb-4 flex items-center gap-3">
        <Avatar name={user.name} size="lg" />
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-bold text-navy-900">{user.name}</p>
          <p className="text-sm text-ink-soft">
            {roleLabel} · {user.loginId.toUpperCase()}
          </p>
        </div>
      </div>
      <div className="space-y-1">
        <Link to="/account" onClick={onClose} className="nav-link">
          <UserCircle size={20} /> Account &amp; password
        </Link>
        <Link to="/install" onClick={onClose} className="nav-link">
          <Download size={20} /> Install the app
        </Link>
        <button
          type="button"
          className="nav-link w-full text-pen-700 hover:bg-pen-50 hover:text-pen-700"
          onClick={async () => {
            onClose();
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          <LogOut size={20} /> Sign out
        </button>
      </div>
    </Sheet>
  );
}

function MoreSheet({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: NavItem[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title="More">
      <div className="space-y-1">
        {items.map((i) => (
          <NavLink key={i.to} to={i.to} onClick={onClose} className="nav-link">
            <i.icon size={20} aria-hidden />
            {i.label}
          </NavLink>
        ))}
      </div>
    </Sheet>
  );
}

function Shell({ children }: { children?: ReactNode }) {
  const { user, institute } = useSession();
  const nav = NAV[user.role];
  const online = useOnline();
  const [accountOpen, setAccountOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const moreActive = nav.more.some((m) => location.pathname.startsWith(m.to));
  const logout = useLogout();
  const navigate = useNavigate();

  // Move focus to the new page's content on navigation so keyboard/screen-reader users land in the right place.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run on pathname change only
  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[16.5rem_minmax(0,1fr)]">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <PwaUpdater />

      {/* Desktop sidebar */}
      <aside
        className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-line bg-card/70 p-4 backdrop-blur md:flex"
        aria-label="Sidebar"
      >
        <Logo name={institute.name} />
        <nav aria-label="Primary" className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {[...nav.primary, ...nav.more].map((i) => (
            <SideLink key={i.to} item={i} />
          ))}
        </nav>
        <div className="rounded-2xl border border-line bg-paper p-3">
          <Link to="/account" className="flex items-center gap-3 rounded-xl p-1 hover:bg-navy-50">
            <Avatar name={user.name} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-navy-900">{user.name}</span>
              <span className="block text-xs capitalize text-ink-faint">
                {user.role === 'family' ? 'Student / Parent' : user.role}
              </span>
            </span>
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm mt-2 w-full justify-start"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Phone header */}
        <header className="pt-safe sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-paper/90 px-4 py-2.5 backdrop-blur md:hidden">
          <Logo name={institute.name} />
          <button
            type="button"
            className="rounded-full focus-visible:outline-offset-4"
            onClick={() => setAccountOpen(true)}
            aria-label="Account menu"
          >
            <Avatar name={user.name} />
          </button>
        </header>

        {!online ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 bg-marigold-100 px-4 py-2 text-sm font-bold text-marigold-700"
          >
            <WifiOff size={16} /> You're offline. Changes can't be saved until you reconnect.
          </div>
        ) : null}

        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 outline-none md:px-8 md:pb-14 md:pt-9"
        >
          <ChildSwitcher />
          <Suspense
            fallback={
              <div className="space-y-4">
                <Skeleton className="h-9 w-1/2" />
                <Skeleton className="h-32 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            }
          >
            {children ?? <Outlet />}
          </Suspense>
        </main>

        <footer className="hidden border-t border-line px-8 py-5 text-sm text-ink-faint md:block">
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <span className="font-semibold text-ink-soft">{institute.name}</span>
            {institute.phone ? (
              <a className="hover:text-navy-700 hover:underline" href={`tel:${institute.phone}`}>
                {institute.phone}
              </a>
            ) : null}
            <Link className="hover:text-navy-700 hover:underline" to="/account">
              Account
            </Link>
            <Link className="hover:text-navy-700 hover:underline" to="/install">
              Install the app
            </Link>
          </nav>
        </footer>
      </div>

      {/* Phone tab bar */}
      <nav
        aria-label="Primary"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-card/95 backdrop-blur md:hidden"
      >
        {nav.primary.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className="tab-bar-link">
            <span className="tab-icon">
              <i.icon size={21} aria-hidden />
            </span>
            {i.label}
          </NavLink>
        ))}
        {nav.more.length ? (
          <button
            type="button"
            className="tab-bar-link"
            aria-current={moreActive ? 'page' : undefined}
            aria-haspopup="dialog"
            onClick={() => setMoreOpen(true)}
          >
            <span className="tab-icon">
              <MoreHorizontal size={21} aria-hidden />
            </span>
            More
          </button>
        ) : null}
      </nav>

      <AccountSheet open={accountOpen} onClose={() => setAccountOpen(false)} />
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} items={nav.more} />
    </div>
  );
}

/** Wraps every signed-in screen. Pass children to render a specific page, or nest as a layout route. */
export function AppShell({ children }: { children?: ReactNode }) {
  return (
    <ActiveStudentProvider>
      <Shell>{children}</Shell>
    </ActiveStudentProvider>
  );
}
