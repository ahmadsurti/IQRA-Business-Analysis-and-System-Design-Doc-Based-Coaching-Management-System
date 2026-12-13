import type { ExamDetail } from '@iqra/shared';
import { Check, Circle, CircleAlert, CircleDashed, type LucideIcon } from 'lucide-react';
import { type CSSProperties, type Dispatch, type KeyboardEvent, useId } from 'react';
import { cn } from '@/lib/format';
import { Avatar, Badge, type BadgeTone } from '@/ui';
import {
  type CellDraft,
  cellKey,
  cellOf,
  type Grid,
  type MarksAction,
  parseCell,
  type RowStatus,
  rowSummary,
  sanitizeMarksText,
} from './marksState';
import { formatMarks } from './resultsView';
import { stagger } from './stagger';

/**
 * On a phone each student is a card with one big row per subject. From lg up the same markup becomes a
 * spreadsheet row: name column, then one column per subject. One DOM means one tab order, one set of
 * labels and no matchMedia. `--cols` is the subject count.
 */
const COLUMNS = 'lg:grid lg:grid-cols-[12.5rem_repeat(var(--cols),minmax(8.5rem,1fr))]';

const STATUS: Record<RowStatus, { tone: BadgeTone; stripe: string; icon: LucideIcon }> = {
  done: { tone: 'good', stripe: 'border-l-leaf-500', icon: Check },
  partial: { tone: 'warn', stripe: 'border-l-marigold-500', icon: CircleDashed },
  empty: { tone: 'neutral', stripe: 'border-l-line-strong', icon: Circle },
  invalid: { tone: 'bad', stripe: 'border-l-pen-500', icon: CircleAlert },
};

const statusLabel = (status: RowStatus, entered: number, total: number) =>
  status === 'done'
    ? 'Done'
    : status === 'partial'
      ? `${entered} of ${total}`
      : status === 'invalid'
        ? 'Check marks'
        : 'Not started';

type Subject = ExamDetail['subjects'][number];
type Student = ExamDetail['students'][number];

function MarkCell({
  student,
  subject,
  cell,
  rowId,
  dispatch,
}: {
  student: Student;
  subject: Subject;
  cell: CellDraft;
  rowId: string;
  dispatch: Dispatch<MarksAction>;
}) {
  const key = cellKey(student.studentId, subject.id);
  const parsed = parseCell(cell, subject.maxMarks);
  const invalid = parsed.kind === 'invalid';
  const inputId = `${rowId}-${subject.id}`;
  const out = formatMarks(subject.maxMarks);
  return (
    <div className="border-t border-line px-4 py-2.5 lg:border-t-0 lg:px-1.5 lg:py-2">
      <div className="flex items-center gap-3 lg:gap-1.5">
        {/* On lg the column header names the subject; the label stays for assistive tech. */}
        <label htmlFor={inputId} className="min-w-0 flex-1 lg:sr-only">
          <span className="block break-words text-[0.95rem] font-bold text-navy-900">
            {subject.name}
          </span>
          <span className="block text-[0.75rem] font-semibold text-ink-faint">out of {out}</span>
        </label>
        <input
          id={inputId}
          data-mark
          data-subject={subject.id}
          type="text"
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          disabled={cell.absent}
          aria-label={`${subject.name} marks for ${student.name}, out of ${out}`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${inputId}-err` : undefined}
          placeholder={cell.absent ? 'Absent' : '–'}
          value={cell.text}
          onChange={(e) => dispatch({ type: 'type', key, text: sanitizeMarksText(e.target.value) })}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(
            // The scroll margins keep a focused box clear of the pinned header and the sticky save bar.
            'input num h-12 w-24 scroll-mt-20 scroll-mb-44 text-center text-lg font-bold lg:h-11 lg:w-full lg:min-w-0 lg:px-1',
            cell.absent && 'border-pen-100 bg-pen-50 text-pen-700 placeholder:text-pen-700',
          )}
        />
        <label className="flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-[0.8rem] font-bold text-ink-soft transition hover:bg-pen-50 hover:text-pen-700 has-checked:text-pen-700 lg:px-1">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-pen-600"
            checked={cell.absent}
            aria-label={`${subject.name} absent for ${student.name}`}
            onChange={(e) => dispatch({ type: 'absent', key, absent: e.target.checked })}
          />
          <span aria-hidden className="lg:hidden">
            Absent
          </span>
          <span aria-hidden className="hidden lg:inline">
            Abs.
          </span>
        </label>
      </div>
      {invalid ? (
        <p id={`${inputId}-err`} className="field-error" role="alert">
          {parsed.message}
        </p>
      ) : null}
    </div>
  );
}

function StudentRow({
  student,
  subjects,
  draft,
  index,
  dispatch,
}: {
  student: Student;
  subjects: Subject[];
  draft: Grid;
  index: number;
  dispatch: Dispatch<MarksAction>;
}) {
  const rowId = useId();
  const { status, entered, total } = rowSummary(student.studentId, subjects, draft);
  const { tone, stripe, icon: Icon } = STATUS[status];
  return (
    <li
      className={cn(
        'card rise border-l-4 lg:rounded-none lg:border-0 lg:border-t lg:border-l-4 lg:shadow-none lg:first:border-t-0',
        stripe,
        COLUMNS,
      )}
      style={stagger(index)}
    >
      <div className="flex items-center gap-3 px-4 py-3 lg:sticky lg:left-0 lg:z-10 lg:flex-col lg:items-start lg:gap-1.5 lg:bg-card lg:px-3 lg:py-2.5">
        <Avatar name={student.name} size="sm" className="lg:hidden" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-[0.95rem] leading-snug font-bold text-navy-900">
            {student.name}
          </p>
          <p className="text-[0.75rem] font-semibold text-ink-faint">{student.admissionNo}</p>
        </div>
        <Badge tone={tone}>
          <Icon size={13} strokeWidth={3} aria-hidden /> {statusLabel(status, entered, total)}
        </Badge>
      </div>
      {subjects.map((subject) => (
        <MarkCell
          key={subject.id}
          student={student}
          subject={subject}
          cell={cellOf(draft, cellKey(student.studentId, subject.id))}
          rowId={rowId}
          dispatch={dispatch}
        />
      ))}
    </li>
  );
}

/** Enter / the phone's "Next" key moves on to the next open box; the arrow keys move down or up the same subject. */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  const from = e.target;
  if (!(from instanceof HTMLInputElement) || from.dataset.mark === undefined) return;
  if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const boxes = [...e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-mark]:enabled')];
  const pool =
    e.key === 'Enter' ? boxes : boxes.filter((b) => b.dataset.subject === from.dataset.subject);
  const next = pool[pool.indexOf(from) + (e.key === 'ArrowUp' ? -1 : 1)];
  e.preventDefault();
  next?.focus();
}

export function MarksGrid({
  detail,
  draft,
  saving,
  dispatch,
}: {
  detail: ExamDetail;
  draft: Grid;
  saving: boolean;
  dispatch: Dispatch<MarksAction>;
}) {
  const { subjects, students } = detail;
  return (
    // Inputs lock while a save is in flight so a keystroke cannot be lost to the reset that follows it.
    <fieldset disabled={saving} onKeyDown={moveFocus} className="min-w-0">
      <legend className="sr-only">Marks for {detail.exam.title}</legend>
      <div className="lg:overflow-x-auto lg:rounded-(--radius-card) lg:border lg:border-line lg:bg-card lg:shadow-(--shadow-card)">
        <div
          style={{ '--cols': subjects.length } as CSSProperties}
          className="lg:min-w-[calc(12.5rem+var(--cols)*8.5rem)]"
        >
          <div
            aria-hidden
            className={cn(
              COLUMNS,
              'hidden items-end border-b border-line bg-paper-deep py-2 text-ink-soft',
            )}
          >
            <span className="eyebrow sticky left-0 bg-paper-deep px-3">Student</span>
            {subjects.map((s) => (
              <span key={s.id} className="px-1.5 text-center">
                <span className="block text-[0.82rem] font-bold text-navy-900">{s.name}</span>
                <span className="eyebrow">out of {formatMarks(s.maxMarks)}</span>
              </span>
            ))}
          </div>
          <ul className="space-y-3 lg:space-y-0">
            {students.map((student, i) => (
              <StudentRow
                key={student.studentId}
                student={student}
                subjects={subjects}
                draft={draft}
                index={i}
                dispatch={dispatch}
              />
            ))}
          </ul>
        </div>
      </div>
    </fieldset>
  );
}
