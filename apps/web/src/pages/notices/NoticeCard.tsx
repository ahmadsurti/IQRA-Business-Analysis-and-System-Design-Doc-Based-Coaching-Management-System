import { Clock, Pin, Users } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/format';
import { Badge } from '@/ui';
import { splitLinks } from './linkify';

/** Text with its http(s) links made tappable. Built from React text nodes and <a>, never from HTML strings. */
export function Linkified({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((p) =>
        p.href ? (
          <a
            key={p.at}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-navy-700 underline underline-offset-2 hover:text-navy-900"
          >
            {p.text}
          </a>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

export interface NoticeView {
  title: string;
  body: string;
  /** "Everyone" or a batch name. */
  audience: string;
  pinned: boolean;
  expired: boolean;
  /** Already formatted, e.g. "Today · Meera Joshi". */
  byline: string;
}

/** One notice, as the list and the composer's live preview both show it. */
export function NoticeCard({
  notice,
  actions,
  className,
  style,
}: {
  notice: NoticeView;
  actions?: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <article
      className={cn(
        'card card-pad',
        notice.pinned && 'border-marigold-300 bg-marigold-50/70',
        notice.expired && 'opacity-80',
        className,
      )}
      style={style}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">
          <Users size={12} aria-hidden /> {notice.audience}
        </Badge>
        {notice.pinned ? (
          <Badge tone="warn">
            <Pin size={12} aria-hidden /> Pinned
          </Badge>
        ) : null}
        {notice.expired ? (
          <Badge tone="neutral">
            <Clock size={12} aria-hidden /> Expired · families no longer see it
          </Badge>
        ) : null}
      </div>
      <h2 className="mt-2.5 break-words text-balance font-display text-xl font-bold text-navy-900">
        {notice.title}
      </h2>
      <p className="mt-2 whitespace-pre-line break-words text-[0.97rem] leading-relaxed text-ink">
        <Linkified text={notice.body} />
      </p>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
        <p className="min-w-0 text-[0.8rem] font-semibold text-ink-faint">{notice.byline}</p>
        {actions}
      </div>
    </article>
  );
}
