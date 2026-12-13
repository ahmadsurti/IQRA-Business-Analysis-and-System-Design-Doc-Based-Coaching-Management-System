import { Megaphone, Pin } from 'lucide-react';
import { Link } from 'react-router';
import { postedLabel } from '@/pages/notices/postedLabel';
import { Async, Badge, ButtonLink, EmptyState, SectionTitle, SkeletonList } from '@/ui';
import { useLatestNotices } from './homeQueries';
import { stagger } from './stagger';

/** The three newest notices. Rows are plain text (the full, link-aware notice lives on /notices). */
export function LatestNotices({ canPost }: { canPost: boolean }) {
  const notices = useLatestNotices();

  return (
    <section aria-label="Latest notices">
      <SectionTitle
        action={
          <Link
            to="/notices"
            className="inline-flex min-h-11 items-center text-[0.85rem] font-bold text-navy-600 hover:underline"
          >
            All notices
          </Link>
        }
      >
        Latest notices
      </SectionTitle>
      <Async query={notices} skeleton={<SkeletonList rows={2} />}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState
              icon={<Megaphone size={26} />}
              title="No notices yet"
              message={
                canPost
                  ? 'Post a holiday, a test date or a reminder. Families see it in the app.'
                  : 'Announcements from the institute will show up here.'
              }
              action={
                canPost ? <ButtonLink to="/notices/new">Post a notice</ButtonLink> : undefined
              }
            />
          ) : (
            <ul className="card divide-line overflow-hidden">
              {items.map((n, i) => (
                <li key={n.id} className="rise" style={stagger(i)}>
                  <Link
                    to="/notices"
                    className="block px-4 py-3.5 transition hover:bg-navy-50/70 focus-visible:-outline-offset-4"
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-display text-[1.05rem] font-bold text-navy-900">
                        {n.title}
                      </span>
                      {n.pinned ? (
                        <Pin size={14} className="shrink-0 text-marigold-700" aria-label="Pinned" />
                      ) : null}
                    </span>
                    <span className="mt-1 line-clamp-2 whitespace-pre-line break-words text-[0.88rem] text-ink-soft">
                      {n.body}
                    </span>
                    <span className="mt-2 flex items-center gap-2 text-[0.75rem] font-semibold text-ink-faint">
                      <Badge tone={n.batchName ? 'neutral' : 'info'}>
                        {n.batchName ?? 'Everyone'}
                      </Badge>
                      {postedLabel(n.createdAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </Async>
    </section>
  );
}
