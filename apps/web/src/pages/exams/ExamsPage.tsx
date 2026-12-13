import { todayIST } from '@iqra/shared';
import { GraduationCap, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useBatches } from '@/pages/settings/queries';
import { Async, Button, ButtonLink, EmptyState, PageHeader, Select, SkeletonList } from '@/ui';
import { ExamCard } from './ExamCard';
import { groupExams } from './examGroups';
import { useExamList } from './examQueries';

/** /exams for owner and staff: what needs doing first. The batch filter lives in the URL so Back from an exam keeps it. */
export default function ExamsPage() {
  const [params, setParams] = useSearchParams();
  const batchId = params.get('batch') ?? '';
  const batches = useBatches();
  const exams = useExamList(batchId);
  const setBatch = (value: string) => setParams(value ? { batch: value } : {}, { replace: true });
  const newExam = (
    <ButtonLink to="/exams/new">
      <Plus size={18} aria-hidden /> New exam
    </ButtonLink>
  );

  return (
    <>
      <PageHeader
        title="Exams"
        highlight="Exams"
        crumbs={[{ label: 'Home', to: '/' }]}
        subtitle="Set a test, enter marks as they come in, then publish the results to families."
        actions={newExam}
      />

      {(batches.data?.length ?? 0) > 1 ? (
        <div className="mb-5 max-w-xs">
          <Select aria-label="Batch" value={batchId} onChange={(e) => setBatch(e.target.value)}>
            <option value="">All batches</option>
            {batches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.active ? '' : ' (archived)'}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      <Async query={exams} skeleton={<SkeletonList rows={4} />}>
        {(items) =>
          items.length === 0 ? (
            batchId ? (
              <EmptyState
                icon={<GraduationCap size={26} />}
                title="No exams for this batch"
                message="Nothing has been set for this batch yet."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button variant="secondary" onClick={() => setBatch('')}>
                      Show all batches
                    </Button>
                    {newExam}
                  </div>
                }
              />
            ) : (
              <EmptyState
                icon={<GraduationCap size={26} />}
                title="No exams yet"
                message="Create your first exam, enter the marks, and families see their results in the app."
                action={newExam}
              />
            )
          ) : (
            <div className="space-y-8">
              {groupExams(items, todayIST()).map((group) => (
                <section key={group.id} aria-labelledby={`group-${group.id}`}>
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <h2
                      id={`group-${group.id}`}
                      className="font-display text-xl font-bold text-navy-900"
                    >
                      {group.title}
                      <span className="ml-2 text-[0.95rem] font-semibold text-ink-faint">
                        {group.items.length}
                      </span>
                    </h2>
                    <p className="text-[0.82rem] text-ink-faint">{group.hint}</p>
                  </div>
                  <ul className="grid gap-3 xl:grid-cols-2">
                    {group.items.map((exam, i) => (
                      <li key={exam.id}>
                        <ExamCard exam={exam} group={group.id} index={i} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )
        }
      </Async>
    </>
  );
}
