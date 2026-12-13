import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, api, errorMessage, unwrap } from '@/lib/api';
import { pluralize } from '@/lib/format';
import { stagger } from '@/pages/home/stagger';
import { Badge, Button, Segmented, StatTile } from '@/ui';
import type { ParsedCsv } from './csv';
import {
  type CreatedLogin,
  createdLogins,
  importable,
  problemsCsv,
  type ReviewRow,
  tally,
} from './csvReview';
import { refreshPeople } from './queries';
import { saveCsv } from './saveCsv';

type View = 'fix' | 'ready' | 'all';

function Row({ row, index }: { row: ReviewRow; index: number }) {
  const flagged = row.warnings.length > 0;
  return (
    <li className="card card-pad rise" style={stagger(index)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Row {row.rowNo}</p>
          <p className="truncate font-bold text-navy-900">{row.name || 'No name'}</p>
          <p className="truncate text-[0.82rem] text-ink-soft">{row.batch || 'No batch'}</p>
        </div>
        {!row.ok ? (
          <Badge tone="bad" className="shrink-0">
            <AlertCircle size={12} aria-hidden /> Needs fixing
          </Badge>
        ) : flagged ? (
          <Badge tone="warn" className="shrink-0">
            <TriangleAlert size={12} aria-hidden /> Possible duplicate
          </Badge>
        ) : (
          <Badge tone="good" className="shrink-0">
            <CheckCircle2 size={12} aria-hidden /> Ready
          </Badge>
        )}
      </div>
      {row.errors.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm font-semibold text-pen-700">
          {row.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
      {row.warnings.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm text-marigold-700">
          {row.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Step 3: what would happen if this file were imported. Nothing is saved until the button at the bottom. */
export function ImportReview({
  parsed,
  review,
  onBack,
  onDone,
}: {
  parsed: ParsedCsv;
  review: ReviewRow[];
  onBack: () => void;
  onDone: (logins: CreatedLogin[]) => void;
}) {
  const qc = useQueryClient();
  const counts = tally(review);
  const [withDuplicates, setWithDuplicates] = useState(false);
  const [view, setView] = useState<View>(counts.bad > 0 ? 'fix' : 'ready');
  const [committing, setCommitting] = useState(false);
  const [failure, setFailure] = useState<{ message: string; unsure: boolean } | null>(null);

  const toImport = importable(review, withDuplicates);
  const left = review.length - toImport.length;
  const shown = review.filter((r) => (view === 'all' ? true : view === 'fix' ? !r.ok : r.ok));

  const commit = async () => {
    setCommitting(true);
    setFailure(null);
    const sent = toImport.map((r) => r.payload);
    try {
      const result = await unwrap(api.students.import.commit.$post({ json: { rows: sent } }));
      void refreshPeople(qc);
      onDone(createdLogins(result, sent));
    } catch (e) {
      // A dropped connection can happen after the server already saved everything.
      setFailure({ message: errorMessage(e), unsure: e instanceof ApiError && e.status === 0 });
      setCommitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-3">
        <StatTile index={0} label="Ready" value={counts.ready} tone="good" />
        <StatTile
          index={1}
          label="To fix"
          value={counts.bad}
          tone={counts.bad > 0 ? 'bad' : 'neutral'}
        />
        <StatTile
          index={2}
          label="Repeats"
          value={counts.duplicates}
          tone={counts.duplicates > 0 ? 'warn' : 'neutral'}
        />
      </div>

      {counts.bad > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pen-100 bg-pen-50 px-4 py-3">
          <p className="min-w-0 flex-[1_1_14rem] text-sm text-pen-700">
            <strong>{pluralize(counts.bad, 'row')}</strong> can't be imported yet. Download them,
            fix them in your spreadsheet, and import that file afterwards.
          </p>
          <Button
            variant="soft-danger"
            onClick={() => saveCsv('iqra-import-problems.csv', problemsCsv(parsed, review))}
          >
            <Download size={18} aria-hidden /> Download problems
          </Button>
        </div>
      ) : null}

      {counts.duplicates > 0 ? (
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-paper-deep/50 px-4 py-3">
          <input
            type="checkbox"
            className="mt-0.5 size-5 accent-navy-800"
            checked={withDuplicates}
            onChange={(e) => setWithDuplicates(e.target.checked)}
          />
          <span className="text-sm text-ink-soft">
            <strong className="text-navy-900">
              Also import the {pluralize(counts.duplicates, 'possible duplicate')}
            </strong>
            <br />
            They match a student who already exists (same name and phone). They are left out unless
            you tick this.
          </span>
        </label>
      ) : null}

      <div>
        <Segmented
          label="Which rows to show"
          value={view}
          onChange={setView}
          options={[
            { value: 'fix', label: 'To fix', count: counts.bad },
            { value: 'ready', label: 'Ready', count: counts.ready + counts.duplicates },
            { value: 'all', label: 'All', count: review.length },
          ]}
        />
        {shown.length === 0 ? (
          <p className="mt-4 rounded-xl border border-line bg-card px-4 py-6 text-center text-ink-soft">
            {view === 'fix' ? 'Nothing to fix. Every row is fine.' : 'No rows to show here.'}
          </p>
        ) : (
          <ul className="mt-4 space-y-3" aria-label="Rows">
            {shown.map((r, i) => (
              <Row key={r.rowNo} row={r} index={i} />
            ))}
          </ul>
        )}
      </div>

      {failure ? (
        <div role="alert" className="rounded-xl bg-pen-50 px-4 py-3 text-sm text-pen-700">
          <p className="font-semibold">
            {failure.unsure
              ? 'The connection dropped, so we cannot tell if the import went through.'
              : failure.message}
          </p>
          {failure.unsure ? (
            <p className="mt-1">
              <Link to="/students" className="font-bold underline underline-offset-2">
                Open the student list
              </Link>{' '}
              and look for them before you try again, or you may add everyone twice.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-xl border border-line bg-card px-4 py-4">
        <p className="text-sm text-ink-soft">
          <strong className="text-navy-900">Nothing is saved yet.</strong> Each imported student
          gets a family login. Their temporary passwords appear once, on the next screen.
          {left > 0 ? ` ${pluralize(left, 'row')} will be left out.` : ''}
        </p>
        <div className="mt-3 flex flex-wrap gap-3">
          <Button
            size="lg"
            onClick={() => void commit()}
            disabled={toImport.length === 0}
            loading={committing}
            className="flex-1 sm:flex-none"
          >
            Import {pluralize(toImport.length, 'student')}
          </Button>
          <Button size="lg" variant="ghost" onClick={onBack} disabled={committing}>
            Back
          </Button>
        </div>
      </div>
    </div>
  );
}
