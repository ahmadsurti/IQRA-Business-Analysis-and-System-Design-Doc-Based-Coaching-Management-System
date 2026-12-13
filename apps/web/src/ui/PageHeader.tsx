import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface Crumb {
  label: string;
  to: string;
}

/**
 * Standard page title block. `crumbs` = ancestors (each a working link); the current page is the title.
 * On phones only the immediate parent shows (as a back link); from md up the full trail shows.
 */
export function PageHeader({
  title,
  highlight,
  subtitle,
  crumbs = [],
  actions,
}: {
  title: string;
  highlight?: string;
  subtitle?: ReactNode;
  crumbs?: Crumb[];
  actions?: ReactNode;
}) {
  const parent = crumbs[crumbs.length - 1];
  const idx = highlight ? title.indexOf(highlight) : -1;
  return (
    <header className="mb-5">
      {parent ? (
        <>
          <Link
            to={parent.to}
            className="-ml-2 mb-1 inline-flex min-h-9 items-center gap-0.5 rounded-lg px-2 text-[0.85rem] font-bold text-navy-600 hover:bg-navy-50 md:hidden"
          >
            <ChevronLeft size={18} aria-hidden />
            {parent.label}
          </Link>
          <nav aria-label="Breadcrumb" className="mb-1 hidden md:block">
            <ol className="crumbs">
              {crumbs.map((c) => (
                <li key={c.to} className="flex items-center gap-1">
                  <Link to={c.to}>{c.label}</Link>
                  <span aria-hidden>/</span>
                </li>
              ))}
              <li aria-current="page" className="px-1 text-ink-soft">
                {title}
              </li>
            </ol>
          </nav>
        </>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-balance text-[1.7rem] font-extrabold leading-tight text-navy-900 sm:text-[2rem]">
            {idx >= 0 ? (
              <>
                {title.slice(0, idx)}
                <span className="highlight">{highlight}</span>
                {title.slice(idx + (highlight?.length ?? 0))}
              </>
            ) : (
              title
            )}
          </h1>
          {subtitle ? <p className="mt-1 text-[0.95rem] text-ink-soft">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
