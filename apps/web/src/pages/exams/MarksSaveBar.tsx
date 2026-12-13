import { Save, Trophy } from 'lucide-react';
import { cn, pluralize } from '@/lib/format';
import { Button } from '@/ui';
import type { Pending, Progress } from './marksState';

/** The one sentence under the counter: what needs attention, most urgent first. */
function note(
  counts: Progress,
  changes: Pending,
  notifies: boolean,
): { text: string; tone: string } {
  if (changes.invalid > 0) {
    return {
      text: `${pluralize(changes.invalid, 'box', 'boxes')} to fix before saving`,
      tone: 'text-pen-600',
    };
  }
  if (changes.entries.length > 0) {
    // On a published exam a save tells the families of the students it touches.
    const told = notifies
      ? ` · ${pluralize(changes.students, 'family', 'families')} will be told`
      : '';
    return {
      text: `${pluralize(changes.entries.length, 'change')} not saved yet${told}`,
      tone: 'text-marigold-700',
    };
  }
  const left = counts.partial + counts.empty;
  if (left > 0) {
    const bits = [
      counts.partial > 0 ? `${counts.partial} partly filled` : '',
      counts.empty > 0 ? `${counts.empty} not started` : '',
    ];
    return { text: bits.filter(Boolean).join(' · '), tone: 'text-ink-soft' };
  }
  return { text: 'Everything is saved', tone: 'text-leaf-700' };
}

/**
 * Pinned above the phone tab bar (3.5rem plus its own safe-area padding), on the bottom edge from md up.
 * The counter is always in view while you scroll; once everything is saved the button turns into the way
 * on: the results.
 */
export function MarksSaveBar({
  counts,
  changes,
  hasMarks,
  notifies,
  saving,
  error,
  onSave,
  onViewResults,
}: {
  counts: Progress;
  changes: Pending;
  /** The server holds at least one mark for this exam. */
  hasMarks: boolean;
  /** The exam is published, so saving notifies the families of the changed students. */
  notifies: boolean;
  saving: boolean;
  error: string | null;
  onSave: () => void;
  onViewResults: () => void;
}) {
  const { text, tone } = note(counts, changes, notifies);
  const percent = counts.students > 0 ? Math.round((counts.done / counts.students) * 100) : 0;
  const showResults = !changes.dirty && hasMarks;
  return (
    <div className="sticky bottom-[calc(3.5rem+1px+max(0.75rem,env(safe-area-inset-bottom)))] z-20 -mx-4 mt-4 border-t border-line bg-card/95 px-4 pt-3.5 pb-3 shadow-[0_-8px_24px_-18px_rgb(15_31_61/0.5)] backdrop-blur md:bottom-0 md:-mx-8 md:px-8">
      <div aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-paper-deep">
        <div
          className="h-full bg-marigold-500 transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      {error ? (
        <p
          role="alert"
          className="mb-2.5 rounded-xl bg-pen-50 px-3.5 py-2.5 text-sm font-semibold text-pen-700"
        >
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="text-[0.95rem] font-extrabold text-navy-900">
            <span className="num text-[1.15rem]">{counts.done}</span> of{' '}
            {pluralize(counts.students, 'student')} done
          </p>
          <p className={cn('text-[0.78rem] font-bold', tone)}>{text}</p>
        </div>
        {showResults ? (
          <Button variant="secondary" size="lg" className="min-w-40" onClick={onViewResults}>
            <Trophy size={18} aria-hidden /> View results
          </Button>
        ) : (
          <Button
            size="lg"
            className="min-w-40"
            disabled={changes.entries.length === 0 || changes.invalid > 0}
            loading={saving}
            onClick={onSave}
          >
            {saving ? null : <Save size={18} aria-hidden />}
            {saving ? 'Saving…' : 'Save marks'}
          </Button>
        )}
      </div>
    </div>
  );
}
