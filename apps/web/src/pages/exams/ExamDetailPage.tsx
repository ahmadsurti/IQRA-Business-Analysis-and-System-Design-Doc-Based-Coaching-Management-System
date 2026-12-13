import { type ExamDetail, formatDate, todayIST } from '@iqra/shared';
import { useParams } from 'react-router';
import { ErrorState, PageHeader, Segmented, SkeletonList, useTabParam } from '@/ui';
import { ExamStatus } from './ExamCard';
import { ExamResultsTab } from './ExamResultsTab';
import { groupOf } from './examGroups';
import { useExamDetail } from './examQueries';
import { MarksEditor } from './MarksEditor';

const TABS = ['marks', 'results'] as const;
const crumbs = [
  { label: 'Home', to: '/' },
  { label: 'Exams', to: '/exams' },
];

function ExamWorkspace({ detail }: { detail: ExamDetail }) {
  const { exam } = detail;
  // A published exam is mostly looked at; a draft is mostly worked on.
  const [tab, setTab] = useTabParam(TABS, exam.status === 'published' ? 'results' : 'marks');
  return (
    <>
      <PageHeader
        title={exam.title}
        crumbs={crumbs}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span>
              {exam.batchName} · {formatDate(exam.heldOn)}
            </span>
            <ExamStatus exam={exam} group={groupOf(exam, todayIST())} />
          </span>
        }
      />
      <Segmented
        label="Exam sections"
        value={tab}
        onChange={setTab}
        className="mb-5 [&>button]:min-h-11"
        options={[
          { value: 'marks', label: 'Marks' },
          { value: 'results', label: 'Results' },
        ]}
      />
      <div role="tabpanel" aria-label={tab === 'marks' ? 'Marks' : 'Results'}>
        {tab === 'marks' ? (
          <MarksEditor
            detail={detail}
            onViewResults={() => setTab('results')}
            onPublished={() => setTab('results')}
          />
        ) : (
          <ExamResultsTab examId={exam.id} onEnterMarks={() => setTab('marks')} />
        )}
      </div>
    </>
  );
}

/** /exams/:id for owner and staff: type the marks in, publish, then see how the class did. */
export default function ExamDetailPage() {
  const { id = '' } = useParams();
  const detail = useExamDetail(id);
  if (!detail.data) {
    return (
      <>
        <PageHeader title="Exam" crumbs={crumbs} />
        {detail.isError ? (
          <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
        ) : (
          <SkeletonList rows={4} />
        )}
      </>
    );
  }
  // Keyed by id so moving between exams starts a fresh grid.
  return <ExamWorkspace key={id} detail={detail.data} />;
}
