import { defaultYearBounds, todayIST } from '@iqra/shared';
import {
  CalendarCheck,
  DatabaseBackup,
  Download,
  type LucideIcon,
  ShieldAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { downloadFile, errorMessage } from '@/lib/api';
import { Button, Card, Field, Input, PageHeader, Select, useToast } from '@/ui';
import { rangeProblem } from './exportRange';
import { useBatches } from './queries';
import { stagger } from './stagger';

function ExportCard({
  icon: Icon,
  title,
  contents,
  index,
  problem,
  path,
  fallbackName,
  label = 'Download CSV',
  className,
  children,
}: {
  icon: LucideIcon;
  title: string;
  contents: string;
  index: number;
  /** Why the file cannot be downloaded right now, if anything. */
  problem?: string | null;
  path: string;
  fallbackName: string;
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadFile(path, fallbackName);
      toast.success(`${title} downloaded. Keep the file somewhere safe.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className={`rise flex flex-col ${className ?? ''}`} style={stagger(index)}>
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-marigold-100 text-marigold-700">
          <Icon size={22} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold text-navy-900">{title}</h2>
          <p className="mt-1 text-[0.9rem] text-ink-soft">{contents}</p>
        </div>
      </div>
      {children ? <div className="mt-4 grid gap-3 sm:grid-cols-2">{children}</div> : null}
      <div className="mt-auto pt-5">
        {problem ? (
          <p role="alert" className="mb-3 text-sm font-semibold text-pen-700">
            {problem}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="mb-3 rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
          >
            {error} Try again in a moment.
          </p>
        ) : null}
        <Button variant="primary" loading={busy} disabled={Boolean(problem)} onClick={download}>
          <Download size={18} aria-hidden /> {label}
        </Button>
      </div>
    </Card>
  );
}

/** From/To for the two date-ranged exports. Starts at the beginning of this academic year. */
function useRange() {
  const today = todayIST();
  const [from, setFrom] = useState(defaultYearBounds(today).startsOn);
  const [to, setTo] = useState(today);
  const fields = (
    <>
      <Field label="From">
        <Input
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => setFrom(e.target.value)}
        />
      </Field>
      <Field label="To">
        <Input
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => setTo(e.target.value)}
        />
      </Field>
    </>
  );
  return { from, to, fields, problem: rangeProblem(from, to) };
}

export default function ExportPage() {
  const today = todayIST();
  const payments = useRange();
  const attendance = useRange();
  const batches = useBatches();
  const [batchId, setBatchId] = useState('');

  const query = (r: { from: string; to: string }, extra?: Record<string, string>) =>
    new URLSearchParams({ from: r.from, to: r.to, ...extra }).toString();

  return (
    <>
      <PageHeader
        title="Export data"
        highlight="Export"
        crumbs={[{ label: 'Settings', to: '/settings' }]}
        subtitle="Your data is yours. Download it as spreadsheets that open in Excel or Google Sheets."
      />
      <aside className="rise mb-6 flex max-w-3xl gap-3 rounded-(--radius-card) border border-pen-100 bg-pen-50 p-4">
        <ShieldAlert className="mt-0.5 shrink-0 text-pen-600" size={22} aria-hidden />
        <div className="text-[0.9rem] text-ink-soft">
          <p className="font-bold text-pen-700">These files contain personal data</p>
          <p className="mt-1">
            Names, phone numbers and fee records, many of them children’s. Save them only on a
            device you trust, do not forward them in WhatsApp groups, and delete them when you are
            done.
          </p>
        </div>
      </aside>

      <div className="grid gap-4 lg:grid-cols-2">
        <ExportCard
          icon={DatabaseBackup}
          title="Full backup"
          index={0}
          className="border-marigold-300 lg:col-span-2"
          contents="The whole database in one file: every student, payment, mark, notice and login. This is your off-site insurance if the server is ever lost. Download it every month (every week for the first two months) and keep it on a private drive. Never share it: it holds passwords in scrambled form as well as personal data."
          path="/export/backup.db"
          fallbackName={`iqra-backup-${today}.db`}
          label="Download full backup"
        />
        <ExportCard
          icon={Users}
          title="Students"
          index={1}
          contents="Every student in one sheet: admission number, name, status, batches, parents and their phone numbers, address, school, date of birth, joining date, fees outstanding and notes."
          path="/export/students.csv"
          fallbackName={`students-${today}.csv`}
        />
        <ExportCard
          icon={Wallet}
          title="Payments"
          index={2}
          contents="Every payment in the dates you choose: receipt number, student, date, amount, mode and reference. Voided receipts are included, marked Void with the reason."
          problem={payments.problem}
          path={`/export/payments.csv?${query(payments)}`}
          fallbackName={`payments-${payments.from}_to_${payments.to}.csv`}
        >
          {payments.fields}
        </ExportCard>
        <ExportCard
          icon={CalendarCheck}
          title="Attendance"
          index={3}
          contents="One row per student per class in the dates you choose: date, batch, title and Present, Absent, Late or Excused."
          problem={attendance.problem}
          path={`/export/attendance.csv?${query(attendance, batchId ? { batchId } : undefined)}`}
          fallbackName={`attendance-${attendance.from}_to_${attendance.to}.csv`}
        >
          {attendance.fields}
          <Field label="Batch" className="sm:col-span-2">
            <Select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
              <option value="">All batches</option>
              {batches.data?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        </ExportCard>
      </div>
      <p className="mt-6 max-w-3xl text-sm text-ink-soft">
        Payments and attendance can be exported for up to one year at a time. Run it again with
        other dates to cover a longer period.
      </p>
    </>
  );
}
