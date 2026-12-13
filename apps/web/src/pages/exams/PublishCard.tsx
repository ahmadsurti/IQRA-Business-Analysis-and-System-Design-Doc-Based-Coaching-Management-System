import type { ExamDetail } from '@iqra/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCircle2, Send, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { pluralize } from '@/lib/format';
import { Button, ConfirmDialog, useToast } from '@/ui';
import { examKey, refreshExams } from './examQueries';
import type { Progress } from './marksState';

/** What families will not see yet, in the words of the people who read it. */
function gaps({ empty, partial }: Progress): string | null {
  if (empty + partial === 0) return null;
  const parts = [
    empty > 0 ? `${pluralize(empty, 'student')} with no marks` : '',
    partial > 0 ? `${pluralize(partial, 'student')} with some subjects missing` : '',
  ];
  return `${parts.filter(Boolean).join(' and ')}. ${empty + partial === 1 ? 'That child' : 'They'} will see "Not entered" for what is missing.`;
}

/**
 * Publishing is deliberately its own block, away from the Save button: it tells every family in the batch.
 * It stays disabled, with the reason written out, until the server would accept it.
 */
export function PublishCard({
  detail,
  counts,
  dirty,
  onPublished,
  onDeleted,
}: {
  detail: ExamDetail;
  counts: Progress;
  /** Unsaved boxes on screen: publishing now would show families something other than what is typed. */
  dirty: boolean;
  onPublished: () => void;
  onDeleted: () => void;
}) {
  const { exam } = detail;
  const qc = useQueryClient();
  const toast = useToast();
  const whyId = useId();
  const [asking, setAsking] = useState<'publish' | 'delete' | null>(null);
  const close = () => setAsking(null);
  const failed = (e: unknown) => {
    toast.error(errorMessage(e));
    close();
    void refreshExams(qc); // e.g. somebody else published it first
  };

  const publish = useMutation({
    mutationFn: () => unwrap(api.exams[':id'].publish.$post({ param: { id: exam.id } })),
    onSuccess: (next) => {
      qc.setQueryData(examKey(exam.id), next);
      void refreshExams(qc);
      toast.success('Results published. Families have been notified.');
      close();
      onPublished();
    },
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => unwrap(api.exams[':id'].$delete({ param: { id: exam.id } })),
    onSuccess: () => {
      void refreshExams(qc);
      toast.success('Exam deleted.');
      close();
      onDeleted();
    },
    onError: failed,
  });

  if (exam.status === 'published') {
    return (
      <section
        aria-label="Published"
        className="mt-8 flex items-start gap-3 rounded-(--radius-card) border border-leaf-100 bg-leaf-50 p-4 sm:p-5"
      >
        <CheckCircle2 className="mt-0.5 shrink-0 text-leaf-600" aria-hidden />
        <div>
          <h2 className="font-display text-lg font-bold text-leaf-700">Results are published</h2>
          <p className="mt-1 text-[0.9rem] text-ink-soft">
            Families can see their marks, rank and the class average. You can still correct a mark:
            that student's family gets a "Marks updated" notification each time you save.
          </p>
        </div>
      </section>
    );
  }

  const blocked = dirty
    ? 'Save your marks first, so families see exactly what you see.'
    : exam.markedCount === 0
      ? 'Enter marks for at least one student first.'
      : null;
  const missing = gaps(counts);

  return (
    <>
      <section
        aria-labelledby={`${whyId}-title`}
        className="mt-8 rounded-(--radius-card) border-2 border-dashed border-line-strong bg-paper-deep/40 p-4 sm:p-5"
      >
        <h2 id={`${whyId}-title`} className="font-display text-xl font-bold text-navy-900">
          Publish results
        </h2>
        <p className="mt-1 max-w-xl text-[0.9rem] text-ink-soft">
          When you are done, publish. Every family in {exam.batchName} gets a notification and can
          see their child's marks, rank and the class average.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="accent"
            size="lg"
            disabled={blocked !== null}
            aria-describedby={blocked ? whyId : undefined}
            onClick={() => setAsking('publish')}
          >
            <Send size={18} aria-hidden /> Publish results
          </Button>
          {blocked ? (
            <p id={whyId} className="min-w-0 flex-1 text-[0.85rem] font-semibold text-marigold-700">
              {blocked}
            </p>
          ) : null}
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <Button variant="soft-danger" size="sm" onClick={() => setAsking('delete')}>
            <Trash2 size={16} aria-hidden /> Delete this exam
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={asking === 'publish'}
        onClose={close}
        onConfirm={() => publish.mutate()}
        loading={publish.isPending}
        title="Publish these results?"
        confirmLabel="Publish and notify"
        message={
          <div className="space-y-3">
            <p className="flex items-start gap-2">
              <BellRing size={18} className="mt-0.5 shrink-0 text-marigold-700" aria-hidden />
              <span>
                The families of {pluralize(exam.studentCount, 'student')} in {exam.batchName} get a
                notification, and each can see their child's marks, rank and the class average.
              </span>
            </p>
            {missing ? <p className="font-semibold text-marigold-700">{missing}</p> : null}
            <p>
              You can still correct marks afterwards, and each family is told when you do. You
              cannot unpublish the exam or delete it.
            </p>
          </div>
        }
      />
      <ConfirmDialog
        open={asking === 'delete'}
        onClose={close}
        onConfirm={() => remove.mutate()}
        loading={remove.isPending}
        tone="danger"
        title={`Delete ${exam.title}?`}
        confirmLabel="Delete exam"
        message={
          exam.markedCount > 0
            ? `This removes the exam and the marks already entered for ${pluralize(exam.markedCount, 'student')}. It cannot be undone.`
            : 'This removes the exam. It cannot be undone.'
        }
      />
    </>
  );
}
