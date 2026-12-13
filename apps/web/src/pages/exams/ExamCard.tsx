import { type ExamListItem, formatDate } from '@iqra/shared';
import { CalendarClock, Check, ChevronRight, ClipboardCheck, PencilLine } from 'lucide-react';
import { Link } from 'react-router';
import { cn, pluralize } from '@/lib/format';
import { Badge } from '@/ui';
import { type ExamGroupId, markedPercent } from './examGroups';
import { formatMarks } from './resultsView';
import { stagger } from './stagger';

export function ExamStatus({ exam, group }: { exam: ExamListItem; group: ExamGroupId }) {
  if (group === 'published') {
    return (
      <Badge tone="good">
        <Check size={13} strokeWidth={3} aria-hidden /> Published
      </Badge>
    );
  }
  if (group === 'upcoming') {
    return (
      <Badge tone="info">
        <CalendarClock size={13} strokeWidth={3} aria-hidden /> Upcoming
      </Badge>
    );
  }
  return exam.studentCount > 0 && exam.markedCount >= exam.studentCount ? (
    <Badge tone="info">
      <ClipboardCheck size={13} strokeWidth={3} aria-hidden /> All students marked
    </Badge>
  ) : (
    <Badge tone="warn">
      <PencilLine size={13} strokeWidth={3} aria-hidden /> Needs marks
    </Badge>
  );
}

/** One exam in the list. The whole card is the link to its marks and results. */
export function ExamCard({
  exam,
  group,
  index,
}: {
  exam: ExamListItem;
  group: ExamGroupId;
  index: number;
}) {
  const complete = exam.studentCount > 0 && exam.markedCount >= exam.studentCount;
  return (
    <Link
      to={`/exams/${exam.id}`}
      className="card rise block h-full p-4 transition duration-150 hover:-translate-y-0.5 hover:border-line-strong sm:p-5"
      style={stagger(index)}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-display text-lg font-bold leading-snug text-navy-900">
            {exam.title}
          </h3>
          <p className="mt-0.5 text-[0.85rem] text-ink-soft">
            {exam.batchName} · {formatDate(exam.heldOn)}
          </p>
        </div>
        <ExamStatus exam={exam} group={group} />
        <ChevronRight size={20} className="mt-0.5 shrink-0 text-ink-faint" aria-hidden />
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-3 text-[0.8rem] font-semibold text-ink-soft">
          <span>
            {pluralize(exam.subjectCount, 'subject')} · {formatMarks(exam.maxTotal)} marks
          </span>
          <span>
            {exam.markedCount} of {pluralize(exam.studentCount, 'student')} marked
          </span>
        </div>
        <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-deep">
          <div
            className={cn('h-full rounded-full', complete ? 'bg-leaf-500' : 'bg-marigold-500')}
            style={{ width: `${markedPercent(exam)}%` }}
          />
        </div>
      </div>
    </Link>
  );
}
