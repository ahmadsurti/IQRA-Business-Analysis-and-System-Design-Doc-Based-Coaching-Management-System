import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useMe } from '@/lib/auth';
import { usePublicInstitute } from './usePublicInstitute';

export function Brand({ name, to = '/' }: { name: string; to?: string }) {
  return (
    <Link to={to} className="flex min-w-0 items-center gap-2.5" aria-label={`${name} home`}>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy-900 font-display text-xl font-black text-marigold-300">
        ا
      </span>
      <span className="truncate font-display text-xl font-extrabold leading-none text-navy-900">
        {name}
      </span>
    </Link>
  );
}

/** Header + footer for screens shown before (or outside) the signed-in shell. */
export function PublicFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { name } = usePublicInstitute();
  const { data: me } = useMe();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="pt-safe mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4 md:px-8">
        <Brand name={name} />
        <nav aria-label="Primary" className="flex items-center gap-1 text-sm font-bold">
          <Link
            to="/install"
            className="hidden rounded-lg px-3 py-2 text-navy-700 hover:bg-navy-50 sm:block"
          >
            Install app
          </Link>
          <Link to={me ? '/' : '/login'} className="btn btn-primary btn-sm">
            {me ? 'Open app' : 'Sign in'}
          </Link>
        </nav>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className={`mx-auto w-full flex-1 px-5 pb-16 outline-none md:px-8 ${wide ? 'max-w-6xl' : 'max-w-xl'}`}
      >
        {children}
      </main>
      <footer className="border-t border-line px-5 py-6 text-sm text-ink-faint md:px-8">
        <nav
          aria-label="Footer"
          className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2"
        >
          <span className="font-display font-bold text-navy-800">{name}</span>
          <Link className="hover:text-navy-700 hover:underline" to="/login">
            Sign in
          </Link>
          <Link className="hover:text-navy-700 hover:underline" to="/install">
            Install the app
          </Link>
          <span className="sm:ml-auto">Accounts are created by the institute office.</span>
        </nav>
      </footer>
    </div>
  );
}
