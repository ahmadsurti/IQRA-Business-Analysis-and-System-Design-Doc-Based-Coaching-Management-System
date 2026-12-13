import { formatDate, type StudentDetail } from '@iqra/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { Badge, Button, Card, ConfirmDialog, SectionTitle, useToast } from '@/ui';
import { ChangeBatchSheet, type Enrollment } from './ChangeBatchSheet';
import { refreshPeople } from './queries';

/** Which batches the student is in. The owner can move them, add them to another, or take them out of one. */
export function BatchesCard({ student, canWrite }: { student: StudentDetail; canWrite: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [changing, setChanging] = useState(false);
  const [leaving, setLeaving] = useState<Enrollment | null>(null);
  const [busy, setBusy] = useState(false);

  const active = student.enrollments.filter((e) => e.status === 'active');
  const past = student.enrollments.filter((e) => e.status !== 'active');

  const leave = async () => {
    if (!leaving) return;
    setBusy(true);
    try {
      await unwrap(
        api.students[':id'].enrollments[':batchId'].$delete({
          param: { id: student.id, batchId: leaving.batchId },
        }),
      );
      toast.success(`${student.name} left ${leaving.batchName}.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      setLeaving(null);
      void refreshPeople(qc);
    }
  };

  return (
    <Card>
      <SectionTitle
        action={
          canWrite ? (
            <Button variant="secondary" size="sm" onClick={() => setChanging(true)}>
              <ArrowRightLeft size={16} aria-hidden /> Change batch
            </Button>
          ) : undefined
        }
      >
        Batches
      </SectionTitle>
      {active.length === 0 ? (
        <p className="text-sm text-ink-soft">Not in any batch right now.</p>
      ) : (
        <ul className="divide-line">
          {active.map((e) => (
            <li
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0"
            >
              <div className="min-w-0">
                <p className="font-bold text-navy-900">{e.batchName}</p>
                <p className="text-[0.82rem] text-ink-soft">
                  {e.academicYearLabel} · since {formatDate(e.joinedOn)}
                </p>
              </div>
              {canWrite && active.length > 1 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-pen-700 hover:bg-pen-50"
                  onClick={() => setLeaving(e)}
                >
                  Leave
                  <span className="sr-only"> {e.batchName}</span>
                </Button>
              ) : (
                <Badge tone="good">Active</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {past.length > 0 ? (
        <div className="mt-3 border-t border-line pt-3">
          <p className="eyebrow mb-1.5">Earlier</p>
          <ul className="space-y-1 text-sm text-ink-soft">
            {past.map((e) => (
              <li key={e.id}>
                {e.batchName} · {e.academicYearLabel}{' '}
                <Badge>{e.status === 'withdrawn' ? 'Left' : 'Completed'}</Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {changing ? (
        <ChangeBatchSheet student={student} current={active} onClose={() => setChanging(false)} />
      ) : null}
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        onConfirm={() => void leave()}
        loading={busy}
        tone="danger"
        title={`Leave ${leaving?.batchName ?? 'batch'}?`}
        confirmLabel="Remove from batch"
        message={`${student.name} will no longer appear on that batch's attendance and exam lists. Their past attendance and results stay in their history.`}
      />
    </Card>
  );
}
