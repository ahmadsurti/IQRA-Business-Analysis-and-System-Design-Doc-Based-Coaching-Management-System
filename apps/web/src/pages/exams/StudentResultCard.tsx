import { formatDate, type StudentResult } from '@iqra/shared';
import { ChevronDown, ChevronRight, Trophy, UserX } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/format';
import { Badge } from '@/ui';
import {
  formatMarks,
  formatPercent,
  percentOfMax,
  rankLabel,
  type Tone,
  toneOf,
} from './resultsView';
import { stagger } from './stagger';

const FILL: Record<Tone, string> = {
  good: 'bg-leaf-500',
  warn: 'bg-marigold-500',
  bad: 'bg-pen-500',
};

/** One subject: the numbers carry the meaning, the bar and its colour only help the eye. */
function SubjectLine({ subject }: { subject: StudentResult['subjects'][number] }) {
  const { marks, maxMarks, absent } = subject;
  const percent = marks === null ? 0 : percentOfMax(marks, maxMarks);
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words text-[0.95rem] font-bold text-navy-900">
          {subject.name}
        </span>
        {absent ? (
          <Badge tone="bad">
            <UserX size={13} strokeWidth={3} aria-hidden /> Absent
          </Badge>
        ) : marks === null ? (
          <span className="text-[0.85rem] font-semibold text-ink-faint">Not entered</span>
        ) : (
          <span className="num shrink-0 text-[0.95rem] text-ink-soft">
            <b className="font-extrabold text-navy-900">{formatMarks(marks)}</b> /{' '}
            {formatMarks(maxMarks)}
            <span className="text-ink-faint"> · {formatPercent(percent)}</span>
          </span>
        )}
      </div>
      {marks === null ? null : (
        <div aria-hidden className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-paper-deep">
          <div
            className={cn('h-full rounded-full', FILL[toneOf(percent)])}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </li>
  );
}

/**
 * One published exam for one student: the big percentage first, then rank and total, and the per-subject
 * breakdown behind a native <details> (keyboard and screen-reader friendly, no JavaScript).
 */
export function StudentResultCard({
  result,
  index,
  defaultOpen,
  classResultsLink,
}: {
  result: StudentResult;
  index: number;
  defaultOpen?: boolean;
  /** Owner and staff get a way into the whole class's ranking; families never do. */
  classResultsLink?: boolean;
}) {
  const { exam, percent, rank, rankedOf, total, maxTotal, classAverage, highestTotal } = result;
  return (
    <article
      className="card rise overflow-hidden"
      style={stagger(index)}
      aria-label={`${exam.title} result`}
    >
      <div className="card-pad">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">
              {formatDate(exam.heldOn)} · {exam.batchName}
            </p>
            <h3 className="mt-1 break-words font-display text-xl font-bold leading-snug text-navy-900">
              {exam.title}
            </h3>
          </div>
          {classResultsLink ? (
            <Link
              to={`/exams/${exam.id}?tab=results`}
              className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[0.85rem] font-bold text-navy-600 hover:bg-navy-50"
            >
              Class results <ChevronRight size={16} aria-hidden />
            </Link>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-4">
          <p className="num text-[3.5rem] font-black leading-none text-navy-900">
            <span className="highlight">{formatPercent(percent)}</span>
          </p>
          <dl className="flex flex-wrap gap-x-7 gap-y-3">
            <div>
              <dt className="eyebrow">Rank</dt>
              <dd className="mt-1 flex items-center gap-1.5 text-[1.05rem] font-extrabold text-navy-900">
                <Trophy
                  size={18}
                  className={rank === 1 ? 'text-marigold-600' : 'text-ink-faint'}
                  aria-hidden
                />
                {rankLabel(rank, rankedOf)}
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Marks</dt>
              <dd className="num mt-1 text-[1.05rem] font-extrabold text-navy-900">
                {formatMarks(total)}{' '}
                <span className="font-bold text-ink-faint">/ {formatMarks(maxTotal)}</span>
              </dd>
            </div>
          </dl>
        </div>

        {classAverage !== null && highestTotal !== null ? (
          <p className="mt-4 text-[0.85rem] text-ink-soft">
            Class average <b className="num text-navy-900">{formatMarks(classAverage)}</b> · Highest{' '}
            <b className="num text-navy-900">{formatMarks(highestTotal)}</b>
          </p>
        ) : null}
      </div>

      <details className="group border-t border-line" open={defaultOpen}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-[0.9rem] font-bold text-navy-700 transition hover:bg-navy-50 sm:px-5 [&::-webkit-details-marker]:hidden">
          Subject by subject
          <ChevronDown
            size={20}
            className="transition duration-200 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <ul className="space-y-4 px-4 pt-1 pb-5 sm:px-5">
          {result.subjects.map((s) => (
            <SubjectLine key={s.examSubjectId} subject={s} />
          ))}
        </ul>
      </details>
    </article>
  );
}
