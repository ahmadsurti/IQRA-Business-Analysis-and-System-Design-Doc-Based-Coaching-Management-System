import { cn, initials } from '@/lib/format';

const tints = [
  'bg-navy-100 text-navy-800',
  'bg-marigold-100 text-marigold-700',
  'bg-leaf-100 text-leaf-700',
  'bg-pen-100 text-pen-700',
  'bg-paper-deep text-ink-soft',
];

export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const dim =
    size === 'sm' ? 'size-8 text-xs' : size === 'lg' ? 'size-14 text-lg' : 'size-10 text-sm';
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-display font-extrabold',
        dim,
        tints[h % tints.length],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
