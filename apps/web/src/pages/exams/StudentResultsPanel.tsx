import { Home, Trophy } from 'lucide-react';
import { useSession } from '@/lib/auth';
import { Async, ButtonLink, EmptyState, SectionTitle, Skeleton } from '@/ui';
import { useStudentResults } from './examQueries';
import { ResultsSummary } from './ResultsSummary';
import { StudentResultCard } from './StudentResultCard';

function PanelSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading results">
      <Skeleton className="h-28 w-full rounded-(--radius-card)" />
      <Skeleton className="h-56 w-full rounded-(--radius-card)" />
    </div>
  );
}

/**
 * Every published exam of one student, newest first. Used for any student by owner and staff (the student's
 * Results tab) and for the active child by a family. The server decides who may see whom.
 */
export function StudentResultsPanel({ studentId }: { studentId: string }) {
  const { user } = useSession();
  const family = user.role === 'family';
  const results = useStudentResults(studentId);
  return (
    <Async query={results} skeleton={<PanelSkeleton />}>
      {(items) =>
        items.length === 0 ? (
          <EmptyState
            icon={<Trophy size={26} />}
            title="No results published yet"
            message={
              family
                ? 'When the centre publishes an exam, the marks and rank show up here and you get a notification.'
                : 'Marks appear here once an exam this student sat has been published.'
            }
            action={
              family ? (
                <ButtonLink to="/" variant="secondary">
                  <Home size={18} aria-hidden /> Back to home
                </ButtonLink>
              ) : (
                <ButtonLink to="/exams" variant="secondary">
                  Go to exams
                </ButtonLink>
              )
            }
          />
        ) : (
          <div className="space-y-5">
            <ResultsSummary results={items} />
            <div>
              <SectionTitle>Exam by exam</SectionTitle>
              <ul className="space-y-4">
                {items.map((result, i) => (
                  <li key={result.exam.id}>
                    <StudentResultCard
                      result={result}
                      index={i + 1}
                      defaultOpen={i === 0}
                      classResultsLink={!family}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )
      }
    </Async>
  );
}
