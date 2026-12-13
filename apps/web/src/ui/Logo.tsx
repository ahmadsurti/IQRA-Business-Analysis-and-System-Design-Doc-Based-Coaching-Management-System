import { Link } from 'react-router';
import { cn } from '@/lib/format';

/**
 * The one place the logo appears. To rebrand: replace public/icons/icon.svg (and rerun `pnpm --filter @iqra/web icons`)
 * and edit the colour tokens at the top of styles.css.
 */
export function Logo({
  name,
  to = '/',
  className,
}: {
  name: string;
  to?: string;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cn('flex min-w-0 items-center gap-2.5', className)}
      aria-label={`${name} home`}
    >
      <img src="/icons/icon.svg" alt="" className="size-9 shrink-0 rounded-xl md:size-10" />
      <span className="truncate font-display text-lg font-extrabold leading-none text-navy-900 md:text-xl">
        {name}
      </span>
    </Link>
  );
}
