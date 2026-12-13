import type { ExamResults, ResultRow } from '@iqra/shared';
import { Eye, Pencil, Trophy, Users } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { cn, pluralize } from '@/lib/format';
import { Async, Button, EmptyState, SectionTitle, Skeleton, StatTile } from '@/ui';
import { useExamResults } from './examQueries';
import {
  formatMarks,
  formatPercent,
  markText,
  percentOfMax,
  type Tone,
  tiedRanks,
  toneOf,
  toppers,
} from './resultsView';
import { stagger } from './stagger';

/**
 * Phone: a card per student (rank, name, total, then the subjects in a small grid). From lg up the same
 * markup is one spreadsheet row, so there is a single DOM, one tab order and no matchMedia.
 * `--cols` is the subject count.
 */
const COLUMNS =
  'lg:grid lg:grid-cols-[3.75rem_minmax(11rem,1.5fr)_8rem_repeat(var(--cols),minmax(4.5rem,1fr))] lg:items-center';

const STRIPE: Record<Tone | 'none', string> = {
  good: 'border-l-leaf-500',
  warn: 'border-l-marigold-500',
  bad: 'border-l-pen-500',
  none: 'border-l-line-strong',
};

/** "Aarav Shah", "Aarav Shah and Diya Patel", "Aarav Shah and 2 others". */
const nameList = (names: string[]) =>
  names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} others`;

function Rank({ row, tied }: { row: ResultRow; tied: boolean }) {
  return (
    <div className="flex flex-col items-center">
      <span
        className={cn(
          'num grid size-11 place-items-center rounded-full text-lg font-black',
          row.rank === 1 ? 'bg-marigold-300 text-navy-900' : 'bg-paper-deep text-navy-800',
        )}
      >
        <span className="sr-only">Rank </span>
        {row.rank ?? '—'}
      </span>
      {/* Two students on the same total share a rank; the next rank is skipped (1, 2, 2, 4). */}
      {tied ? (
        <span className="mt-0.5 text-[0.65rem] font-bold text-ink-faint uppercase">Tied</span>
      ) : null}
    </div>
  );
}

function ResultItem({
  row,
  tied,
  maxTotal,
  subjects,
  index,
}: {
  row: ResultRow;
  tied: boolean;
  maxTotal: number;
  subjects: ExamResults['subjects'];
  index: number;
}) {
  const names = new Map(subjects.map((s) => [s.id, s.name]));
  const tone = row.percent === null ? 'none' : toneOf(row.percent);
  const everyoneAbsent = row.rank === null && row.perSubject.every((s) => s.absent);
  return (
    <li
      className={cn(
        'card rise relative border-l-4 transition duration-150 hover:bg-navy-50/50',
        'lg:rounded-none lg:border-0 lg:border-t lg:border-l-4 lg:shadow-none lg:first:border-t-0',
        STRIPE[tone],
        COLUMNS,
      )}
      style={stagger(index)}
    >
      <div className="flex items-center gap-3 px-4 py-3 lg:contents">
        <Rank row={row} tied={tied} />
        <div className="min-w-0 flex-1 lg:px-2">
          {/* The link stretches over the whole row, so the row is the tap target. */}
          <Link
            to={`/students/${row.studentId}?tab=results`}
            className="block break-words text-[0.95rem] leading-snug font-bold text-navy-900 after:absolute after:inset-0 after:content-[''] hover:underline"
          >
            {row.name}
          </Link>
          <p className="text-[0.75rem] font-semibold text-ink-faint">{row.admissionNo}</p>
        </div>
        <div className="text-right whitespace-nowrap lg:px-2">
          {row.percent === null ? (
            <p className="text-[0.8rem] font-bold text-ink-faint">
              {everyoneAbsent ? 'Absent' : 'Not marked'}
            </p>
          ) : (
            <>
              <p className="num text-xl leading-none font-black text-navy-900">
                {formatMarks(row.total)}
                <span className="text-[0.8rem] font-bold text-ink-faint">
                  {' '}
                  / {formatMarks(maxTotal)}
                </span>
              </p>
              <p className="mt-1 text-[0.8rem] font-bold text-ink-soft">
                {formatPercent(row.percent)}
              </p>
            </>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-x-4 gap-y-2.5 border-t border-line px-4 py-3 lg:contents">
        {row.perSubject.map((cell) => (
          <div key={cell.examSubjectId} className="min-w-0 lg:px-1 lg:text-center">
            <dt className="truncate text-[0.75rem] font-semibold text-ink-faint lg:sr-only">
              {names.get(cell.examSubjectId)}
            </dt>
            <dd
              className={cn(
                'num text-[0.95rem] font-bold',
                cell.absent ? 'text-pen-700' : 'text-navy-900',
              )}
            >
              {markText(cell)}
              {cell.marks === null ? null : (
                <span className="text-[0.75rem] font-semibold text-ink-faint">
                  {' '}
                  / {formatMarks(cell.maxMarks)}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function ResultsList({ results }: { results: ExamResults }) {
  const { rows, subjects, exam } = results;
  const tied = tiedRanks(rows);
  return (
    <div className="lg:overflow-x-auto lg:rounded-(--radius-card) lg:border lg:border-line lg:bg-card lg:shadow-(--shadow-card)">
      <div
        style={{ '--cols': subjects.length } as CSSProperties}
        className="lg:min-w-[calc(22.75rem+var(--cols)*4.5rem)]"
      >
        <div
          aria-hidden
          className={cn(
            COLUMNS,
            'hidden border-b border-line bg-paper-deep py-2 text-center text-ink-soft',
          )}
        >
          <span className="eyebrow">Rank</span>
          <span className="eyebrow px-2 text-left">Student</span>
          <span className="eyebrow px-2 text-right">Total</span>
          {subjects.map((s) => (
            <span key={s.id} className="px-1">
              <span className="block truncate text-[0.82rem] font-bold text-navy-900">
                {s.name}
              </span>
              <span className="eyebrow">out of {formatMarks(s.maxMarks)}</span>
            </span>
          ))}
        </div>
        <ol aria-label={`Ranking for ${exam.title}`} className="space-y-3 lg:space-y-0">
          {rows.map((row, i) => (
            <ResultItem
              key={row.studentId}
              row={row}
              tied={row.rank !== null && tied.has(row.rank)}
              maxTotal={exam.maxTotal}
              subjects={subjects}
              index={i + 3}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}

function Stats({ results }: { results: ExamResults }) {
  const { stats, rows } = results;
  const top = toppers(rows);
  const averagePercent =
    stats.average === null ? null : percentOfMax(stats.average, stats.maxTotal);
  const unranked = rows.length - stats.count;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <StatTile
        label="Class average"
        index={0}
        value={stats.average === null ? '—' : formatMarks(stats.average)}
        hint={
          averagePercent === null
            ? undefined
            : `out of ${formatMarks(stats.maxTotal)} · ${formatPercent(averagePercent)}`
        }
      />
      <StatTile
        label="Top score"
        index={1}
        tone="good"
        icon={<Trophy size={16} aria-hidden />}
        value={stats.highest === null ? '—' : formatMarks(stats.highest)}
        hint={top.length > 0 ? nameList(top) : undefined}
      />
      <StatTile
        label="Ranked"
        index={2}
        icon={<Users size={16} aria-hidden />}
        value={stats.count}
        hint={unranked > 0 ? `${unranked} with no marks` : 'Everyone has marks'}
      />
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading results">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Skeleton className="h-28 rounded-(--radius-card)" />
        <Skeleton className="h-28 rounded-(--radius-card)" />
        <Skeleton className="col-span-2 h-28 rounded-(--radius-card) sm:col-span-1" />
      </div>
      <Skeleton className="h-64 w-full rounded-(--radius-card)" />
    </div>
  );
}

/**
 * The Results tab: how the class did, ranked. A draft shows the same numbers as a preview so the person
 * can check them before families see anything.
 */
export function ExamResultsTab({
  examId,
  onEnterMarks,
}: {
  examId: string;
  onEnterMarks: () => void;
}) {
  const results = useExamResults(examId);
  return (
    <Async query={results} skeleton={<ResultsSkeleton />}>
      {(data) =>
        data.stats.count === 0 ? (
          <EmptyState
            icon={<Trophy size={26} />}
            title="No results to rank yet"
            message="Enter marks for at least one student and the ranking appears here."
            action={
              <Button onClick={onEnterMarks}>
                <Pencil size={18} aria-hidden /> Enter marks
              </Button>
            }
          />
        ) : (
          <div className="space-y-6">
            {data.exam.status === 'draft' ? (
              <div
                role="note"
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-marigold-300 bg-marigold-50 px-4 py-3 text-[0.9rem] font-semibold text-marigold-700"
              >
                <Eye size={20} aria-hidden className="shrink-0" />
                <p className="min-w-0 flex-1 basis-56">
                  Preview only. Families cannot see these until you publish.
                </p>
                <Button variant="secondary" size="sm" onClick={onEnterMarks}>
                  Back to marks
                </Button>
              </div>
            ) : null}
            <Stats results={data} />
            <section aria-label="Ranking">
              <SectionTitle>Ranking</SectionTitle>
              <ResultsList results={data} />
              <p className="mt-3 text-[0.8rem] text-ink-faint">
                {pluralize(data.rows.length, 'student')} on the roster. Students with the same total
                share a rank, and the next rank is skipped.
              </p>
            </section>
          </div>
        )
      }
    </Async>
  );
}
