import type { ExamDetail } from '@iqra/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { useEffect, useReducer, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { pluralize } from '@/lib/format';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { ButtonLink, EmptyState, useToast } from '@/ui';
import { examKey, refreshExams } from './examQueries';
import { MarksGrid } from './MarksGrid';
import { MarksSaveBar } from './MarksSaveBar';
import {
  gridFromDetail,
  initMarks,
  marksReducer,
  type Pending,
  pending,
  progress,
} from './marksState';
import { PublishCard } from './PublishCard';

/**
 * The Marks tab: the grid, the save bar and the publish block. `detail` is read once into a draft; after
 * that the draft is the truth until a save succeeds and the server's answer becomes the new baseline.
 */
export function MarksEditor({
  detail,
  onViewResults,
  onPublished,
}: {
  detail: ExamDetail;
  onViewResults: () => void;
  onPublished: () => void;
}) {
  const { exam } = detail;
  const { user } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [state, dispatch] = useReducer(marksReducer, detail, initMarks);
  const [deleted, setDeleted] = useState(false);

  const changes = pending(detail, state);
  const counts = progress(detail, state.draft);
  // The exam is already confirmed as deleted: its typed marks are meant to go, so do not ask again.
  useUnsavedGuard(changes.dirty && !deleted);
  useEffect(() => {
    if (deleted) navigate('/exams');
  }, [deleted, navigate]);

  const save = useMutation({
    mutationFn: ({ entries }: Pending) =>
      unwrap(api.exams[':id'].marks.$put({ param: { id: exam.id }, json: { entries } })),
    onSuccess: (saved, sent) => {
      qc.setQueryData(examKey(exam.id), saved);
      dispatch({ type: 'saved', grid: gridFromDetail(saved) });
      void refreshExams(qc);
      const who = pluralize(sent.students, 'student');
      toast.success(
        exam.status === 'published'
          ? `Marks updated for ${who}. Their families have been notified.`
          : `Marks saved for ${who}.`,
      );
    },
  });

  const publishBlock = (
    <PublishCard
      detail={detail}
      counts={counts}
      dirty={changes.dirty}
      onPublished={onPublished}
      onDeleted={() => setDeleted(true)}
    />
  );

  if (detail.students.length === 0) {
    return (
      <>
        <EmptyState
          icon={<Users size={26} />}
          title={`No students in ${exam.batchName}`}
          message="Marks are entered per student. Add students to this batch and they appear here."
          action={
            user.role === 'owner' ? (
              <ButtonLink to="/students/new">Add a student</ButtonLink>
            ) : (
              <ButtonLink to="/exams" variant="secondary">
                Back to exams
              </ButtonLink>
            )
          }
        />
        {publishBlock}
      </>
    );
  }

  return (
    <>
      <div>
        <MarksGrid
          detail={detail}
          draft={state.draft}
          saving={save.isPending}
          dispatch={dispatch}
        />
        <MarksSaveBar
          counts={counts}
          changes={changes}
          hasMarks={exam.markedCount > 0}
          notifies={exam.status === 'published'}
          saving={save.isPending}
          error={save.isError ? errorMessage(save.error) : null}
          onSave={() => save.mutate(changes)}
          onViewResults={onViewResults}
        />
      </div>
      {publishBlock}
    </>
  );
}
