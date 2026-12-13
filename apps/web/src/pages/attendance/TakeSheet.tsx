import { can, type RosterResponse, todayIST } from '@iqra/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Info, Lock, type LucideIcon, Users } from 'lucide-react';
import { type ReactNode, useEffect, useReducer, useRef, useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { useSession } from '@/lib/auth';
import { cn, pluralize } from '@/lib/format';
import { useUnsavedGuard } from '@/lib/useUnsavedGuard';
import { Button, ButtonLink, ConfirmDialog, EmptyState, useToast } from '@/ui';
import { AbsenteesPanel } from './AbsenteesPanel';
import { invalidateAttendance, rosterKey } from './attendanceQueries';
import { overviewPath } from './paths';
import { RosterRow } from './RosterRow';
import { SaveBar } from './SaveBar';
import { TakeHeader } from './TakeHeader';
import { changedCount, countMarks, initTake, savePayload, takeReducer } from './takeState';

function Note({
  icon: Icon,
  tone,
  children,
}: {
  icon: LucideIcon;
  tone: 'warn' | 'info';
  children: ReactNode;
}) {
  return (
    <div
      role="note"
      className={cn(
        'mb-1 flex items-start gap-3 rounded-xl border px-4 py-3 text-[0.9rem] font-semibold',
        tone === 'warn'
          ? 'border-marigold-300 bg-marigold-50 text-marigold-700'
          : 'border-navy-100 bg-navy-50 text-navy-700',
      )}
    >
      <Icon size={20} aria-hidden className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

/**
 * The marking screen for one batch and day. The roster is read once: after that, `state` is the truth
 * until a save succeeds and the server's answer becomes the new baseline.
 */
export function TakeSheet({ roster }: { roster: RosterResponse }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [state, dispatch] = useReducer(takeReducer, roster.students, initTake);
  const [confirming, setConfirming] = useState(false);
  const [scrollToAbsentees, setScrollToAbsentees] = useState(false);
  const absenteesRef = useRef<HTMLDivElement>(null);

  const total = roster.students.length;
  const counts = countMarks(state);
  const changed = changedCount(state);
  useUnsavedGuard(changed > 0);

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.attendance.session.$put({
          json: {
            batchId: roster.batch.id,
            date: roster.date,
            slot: roster.slot,
            marks: savePayload(state),
          },
        }),
      ),
    onSuccess: (saved) => {
      const after = countMarks(initTake(saved.students));
      dispatch({ type: 'saved', students: saved.students });
      qc.setQueryData(rosterKey(saved.batch.id, saved.date), saved);
      void invalidateAttendance(qc);
      toast.success(
        `Saved: ${after.present} present, ${after.absent} absent${after.unmarked > 0 ? `, ${after.unmarked} not marked` : ''}.`,
      );
      // The next thing the owner or staff does is message the parents, so bring them into view.
      if (after.absent > 0) setScrollToAbsentees(true);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    if (!scrollToAbsentees) return;
    absenteesRef.current?.scrollIntoView?.({ block: 'start' });
    setScrollToAbsentees(false);
  }, [scrollToAbsentees]);

  if (total === 0) {
    return (
      <EmptyState
        icon={<Users size={26} />}
        title={`No students in ${roster.batch.name}`}
        message={
          can(user.role, 'students:write')
            ? 'Add students to this batch and they will show up here.'
            : 'Ask the owner to add students to this batch.'
        }
        action={
          can(user.role, 'students:write') ? (
            <ButtonLink to="/students/new">Add a student</ButtonLink>
          ) : (
            <ButtonLink to={overviewPath(roster.date)} variant="secondary">
              Back to attendance
            </ButtonLink>
          )
        }
      />
    );
  }

  const { editable } = roster;
  const absentees = roster.students.filter((s) => state.saved[s.studentId] === 'A');
  const markLabel =
    counts.unmarked === 0
      ? 'Everyone is marked'
      : counts.unmarked === total
        ? 'Mark all present'
        : 'Mark the rest present';

  return (
    // Rows this wide are hard to scan on a desktop: keep the marking column narrow.
    <div className="max-w-2xl">
      {!editable ? (
        <Note icon={Lock} tone="warn">
          {roster.lockedReason ?? 'This day cannot be changed'}. You can look, but not change it.
        </Note>
      ) : roster.date < todayIST() ? (
        <Note icon={Info} tone="info">
          You are changing a past day. The change is recorded in the audit log.
        </Note>
      ) : null}

      <TakeHeader batchName={roster.batch.name} date={roster.date} counts={counts} />

      {editable ? (
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[0.85rem] font-semibold text-ink-soft">
            {pluralize(total, 'student')}
          </p>
          {/* aria-disabled, not disabled: pressing it marks the last student, and a disabled button would drop keyboard focus. */}
          <Button
            variant="accent"
            aria-disabled={counts.unmarked === 0}
            className={counts.unmarked === 0 ? 'opacity-50' : undefined}
            onClick={() => counts.unmarked > 0 && dispatch({ type: 'markRestPresent' })}
          >
            <CheckCheck size={18} aria-hidden /> {markLabel}
          </Button>
        </div>
      ) : null}

      <div>
        <ul aria-label="Students" className="mt-3 space-y-2.5">
          {roster.students.map((s, i) => (
            <RosterRow
              key={s.studentId}
              entry={s}
              mark={state.marks[s.studentId] ?? null}
              editable={editable}
              index={i}
              onPick={(status) => dispatch({ type: 'set', studentId: s.studentId, status })}
            />
          ))}
        </ul>
        {editable ? (
          <SaveBar
            changed={changed}
            saved={roster.session !== null || save.isSuccess}
            session={roster.session}
            saving={save.isPending}
            doneTo={overviewPath(roster.date)}
            onSave={() => (counts.unmarked > 0 ? setConfirming(true) : save.mutate())}
          />
        ) : null}
      </div>

      {absentees.length > 0 ? (
        <div ref={absenteesRef} className="scroll-mt-44">
          <AbsenteesPanel absentees={absentees} batchName={roster.batch.name} date={roster.date} />
        </div>
      ) : null}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          save.mutate();
        }}
        title="Some students are not marked"
        message={`${pluralize(counts.unmarked, 'student')} ${counts.unmarked === 1 ? 'has' : 'have'} no mark yet and will have no record for this day until someone marks them. Save anyway?`}
        confirmLabel="Save anyway"
      />
    </div>
  );
}
