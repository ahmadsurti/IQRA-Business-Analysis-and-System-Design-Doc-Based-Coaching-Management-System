import type { RosterResponse } from '@iqra/shared';
import { Save } from 'lucide-react';
import { Button, ButtonLink } from '@/ui';

const timeOf = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso));

/**
 * Pinned above the phone tab bar. That bar is 3.5rem plus its own safe-area padding, so the offset below
 * already clears the home indicator; from md up there is no tab bar and it sits on the bottom edge.
 * Once everything is saved the button becomes "Done", which leads back to the overview instead of a dead end.
 */
export function SaveBar({
  changed,
  saved,
  session,
  saving,
  onSave,
  doneTo,
}: {
  changed: number;
  /** True once the server holds a session for this day (already there, or saved during this visit). */
  saved: boolean;
  session: RosterResponse['session'];
  saving: boolean;
  onSave: () => void;
  doneTo: string;
}) {
  let status = 'Mark students to save';
  if (saved) {
    status = session
      ? `Saved ${timeOf(session.updatedAt)}${session.takenByName ? ` by ${session.takenByName}` : ''}`
      : 'Saved';
  }
  return (
    <div className="sticky bottom-[calc(3.5rem+1px+max(0.75rem,env(safe-area-inset-bottom)))] z-20 -mx-4 mt-4 border-t border-line bg-card/95 px-4 py-3 shadow-[0_-8px_24px_-18px_rgb(15_31_61/0.5)] backdrop-blur md:bottom-0 md:-mx-8 md:px-8">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-[0.85rem] font-bold text-ink-soft" aria-live="polite">
          {changed > 0 ? <span className="text-marigold-700">Not saved yet</span> : status}
        </p>
        {changed === 0 && saved ? (
          <ButtonLink to={doneTo} variant="secondary" size="lg" className="min-w-36">
            Done
          </ButtonLink>
        ) : (
          <Button
            size="lg"
            className="min-w-44"
            disabled={changed === 0}
            loading={saving}
            onClick={onSave}
          >
            {saving ? null : <Save size={18} aria-hidden />}
            {saving ? 'Saving…' : 'Save attendance'}
          </Button>
        )}
      </div>
    </div>
  );
}
