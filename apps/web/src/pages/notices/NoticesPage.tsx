import { can, type Notice } from '@iqra/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { stagger } from '@/pages/home/stagger';
import {
  Async,
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  SkeletonList,
  useToast,
} from '@/ui';
import { NoticeCard } from './NoticeCard';
import { postedLabel } from './postedLabel';

const PAGE = 20;

/** /notices for everyone. The server decides what each role may see; owner and staff can also post and delete. */
export default function NoticesPage() {
  const { user, institute } = useSession();
  const canManage = can(user.role, 'notices:manage');
  const qc = useQueryClient();
  const toast = useToast();
  const [shown, setShown] = useState(PAGE);
  const [doomed, setDoomed] = useState<Notice | null>(null);

  const notices = useQuery({
    queryKey: ['notices', 'list'],
    queryFn: async () => (await unwrap(api.notices.$get())).items,
  });

  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.notices[':id'].$delete({ param: { id } })),
    onSuccess: () => toast.success('Notice deleted.'),
    onError: (e) => toast.error(errorMessage(e)),
    // Also on failure: a 404 means someone else already deleted it, and the list should say so.
    onSettled: async () => {
      setDoomed(null);
      await Promise.all(
        ['notices', 'dashboard'].map((key) => qc.invalidateQueries({ queryKey: [key] })),
      );
    },
  });

  const post = (
    <ButtonLink to="/notices/new" variant="accent">
      <Plus size={18} aria-hidden /> New notice
    </ButtonLink>
  );

  return (
    <>
      <PageHeader
        title="Notices"
        highlight="Notices"
        crumbs={[{ label: 'Home', to: '/' }]}
        subtitle={
          canManage
            ? 'What you have posted to families. Newest first, pinned ones on top.'
            : `Announcements from ${institute.name}.`
        }
        actions={canManage ? post : undefined}
      />

      <Async query={notices} skeleton={<SkeletonList rows={3} />}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState
              icon={<Megaphone size={26} />}
              title={canManage ? 'No notices yet' : 'Nothing new right now'}
              message={
                canManage
                  ? 'Post a holiday, a test date or a fee reminder. Families see it in the app, and get an alert if they turned notifications on.'
                  : 'When the institute posts an announcement, it will appear here.'
              }
              action={canManage ? post : undefined}
            />
          ) : (
            <>
              <ul className="space-y-4">
                {items.slice(0, shown).map((n, i) => (
                  <li key={n.id}>
                    <NoticeCard
                      className="rise"
                      style={stagger(i)}
                      notice={{
                        title: n.title,
                        body: n.body,
                        audience: n.batchName ?? 'Everyone',
                        pinned: n.pinned,
                        expired: n.expired,
                        byline: [postedLabel(n.createdAt), n.createdByName]
                          .filter(Boolean)
                          .join(' · '),
                      }}
                      actions={
                        canManage ? (
                          <Button
                            variant="ghost"
                            className="-mr-2 shrink-0 text-pen-700 hover:bg-pen-50"
                            onClick={() => setDoomed(n)}
                            aria-label={`Delete notice: ${n.title}`}
                          >
                            <Trash2 size={16} aria-hidden /> Delete
                          </Button>
                        ) : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
              {items.length > shown ? (
                <Button
                  variant="secondary"
                  block
                  className="mt-5"
                  onClick={() => setShown((s) => s + PAGE)}
                >
                  Show older notices ({items.length - shown} more)
                </Button>
              ) : null}
            </>
          )
        }
      </Async>

      <ConfirmDialog
        open={doomed !== null}
        onClose={() => setDoomed(null)}
        onConfirm={() => doomed && remove.mutate(doomed.id)}
        title="Delete this notice?"
        message={
          <p>
            “{doomed?.title}” will disappear for everyone. A notification that was already sent
            cannot be taken back.
          </p>
        }
        confirmLabel="Delete notice"
        tone="danger"
        loading={remove.isPending}
      />
    </>
  );
}
