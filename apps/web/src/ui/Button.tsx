import type { ComponentProps, ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/format';

type Variant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'soft-danger' | 'whatsapp';
type Size = 'sm' | 'md' | 'lg';

interface Look {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  icon?: boolean;
}

const look = ({ variant = 'primary', size = 'md', block, icon }: Look, className?: string) =>
  cn(
    'btn',
    `btn-${variant}`,
    size === 'sm' && 'btn-sm',
    size === 'lg' && 'btn-lg',
    block && 'btn-block',
    icon && 'btn-icon',
    className,
  );

export function Button({
  variant,
  size,
  block,
  icon,
  loading,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ComponentProps<'button'> & Look & { loading?: boolean }) {
  return (
    <button
      type={type}
      className={look({ variant, size, block, icon }, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant,
  size,
  block,
  icon,
  className,
  ...rest
}: ComponentProps<typeof Link> & Look) {
  return <Link className={look({ variant, size, block, icon }, className)} {...rest} />;
}

/** Plain <a> styled as a button: external URLs, wa.me links, downloads. */
export function ExternalLink({
  variant,
  size,
  block,
  icon,
  className,
  children,
  ...rest
}: ComponentProps<'a'> & Look & { children: ReactNode }) {
  return (
    <a
      className={look({ variant, size, block, icon }, className)}
      target="_blank"
      rel="noopener noreferrer"
      {...rest}
    >
      {children}
    </a>
  );
}
