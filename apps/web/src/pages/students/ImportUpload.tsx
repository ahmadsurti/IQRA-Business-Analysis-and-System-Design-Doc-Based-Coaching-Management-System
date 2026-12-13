import { todayIST } from '@iqra/shared';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useBatches } from '@/pages/settings/queries';
import { Button, Card } from '@/ui';
import { CsvError, type ParsedCsv, parseCsv } from './csv';
import { templateCsv } from './csvReview';
import { saveCsv } from './saveCsv';

export interface LoadedFile {
  name: string;
  parsed: ParsedCsv;
  /** Replacement characters mean the file was not saved as UTF-8. */
  garbled: boolean;
}

const MAX_BYTES = 2_000_000;

/** Step 1: get the template, then choose the filled-in CSV. */
export function ImportUpload({
  current,
  onLoaded,
  onContinue,
}: {
  current: LoadedFile | null;
  onLoaded: (file: LoadedFile) => void;
  onContinue: () => void;
}) {
  const batches = useBatches();
  const [error, setError] = useState<string | null>(null);
  const open = (batches.data ?? []).filter((b) => b.active);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setError('That is not a CSV file. In Excel use Save As, then choose "CSV UTF-8".');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('That file is far too big to be a student list. Check you chose the right one.');
      return;
    }
    try {
      const text = await file.text();
      onLoaded({ name: file.name, parsed: parseCsv(text), garbled: text.includes('�') });
    } catch (e) {
      setError(
        e instanceof CsvError
          ? e.message
          : 'We could not read that file. Try saving it as CSV again.',
      );
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <ol className="space-y-4">
          <li className="flex gap-3">
            <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-navy-800 font-bold text-white">
              1
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-navy-900">Download the template</p>
              <p className="text-sm text-ink-soft">
                One row per student. Delete the two example rows before you save. Leave the fee
                empty to use the batch fee.
              </p>
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => saveCsv('iqra-students-template.csv', templateCsv(todayIST()))}
              >
                <Download size={18} aria-hidden /> Download template
              </Button>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-navy-800 font-bold text-white">
              2
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-navy-900">Write the batch exactly as it is named here</p>
              {batches.isSuccess && open.length === 0 ? (
                <p className="text-sm text-pen-700">
                  There are no open batches yet, so every row would fail.{' '}
                  <Link to="/settings/batches" className="font-bold underline underline-offset-2">
                    Add a batch first
                  </Link>
                  .
                </p>
              ) : (
                <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Open batches">
                  {open.map((b) => (
                    <li key={b.id} className="badge badge-info">
                      {b.name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
          <li className="flex gap-3">
            <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-navy-800 font-bold text-white">
              3
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-navy-900">Save it as CSV and choose it below</p>
              <p className="text-sm text-ink-soft">
                Up to 500 students at a time. Nothing is saved until you confirm on the last step.
              </p>
            </div>
          </li>
        </ol>
      </Card>

      <label className="group flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-(--radius-card) border-2 border-dashed border-line-strong bg-card px-6 py-8 text-center transition hover:border-navy-500 hover:bg-navy-50 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-marigold-500">
        <input
          type="file"
          accept=".csv,.txt,text/csv"
          className="sr-only"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = ''; // choosing the same file again must still fire
          }}
        />
        <span className="grid size-12 place-items-center rounded-full bg-marigold-100 text-marigold-700 transition group-hover:scale-105">
          <FileSpreadsheet size={24} aria-hidden />
        </span>
        <span className="font-display text-xl font-bold text-navy-900">
          {current ? 'Choose a different CSV file' : 'Choose your CSV file'}
        </span>
        <span className="text-sm text-ink-soft">
          Tap here to pick it from your phone or computer
        </span>
      </label>

      {error ? (
        <p
          role="alert"
          className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
        >
          {error}
        </p>
      ) : null}

      {current ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-leaf-50 px-4 py-3">
          <p className="min-w-0 text-sm text-leaf-700">
            <strong className="break-all">{current.name}</strong> is ready:{' '}
            {current.parsed.records.length} students found.
          </p>
          <Button onClick={onContinue}>Continue</Button>
        </div>
      ) : null}
    </div>
  );
}
