import { TriangleAlert } from 'lucide-react';
import { pluralize } from '@/lib/format';
import { stagger } from '@/pages/home/stagger';
import { Button, Field, Select } from '@/ui';
import { duplicateHeaders, mappingProblem } from './csv';
import type { LoadedFile } from './ImportUpload';
import { IMPORT_FIELDS, type Mapping } from './importFields';

/** Step 2: which column of the file holds which piece of information. Matched automatically, fixable by hand. */
export function ImportMapping({
  file,
  mapping,
  onMapping,
  onBack,
  onContinue,
  busy,
  error,
}: {
  file: LoadedFile;
  mapping: Mapping;
  onMapping: (m: Mapping) => void;
  onBack: () => void;
  onContinue: () => void;
  busy: boolean;
  error: string | null;
}) {
  const { headers, records } = file.parsed;
  const dupes = duplicateHeaders(headers);
  const problem = mappingProblem(mapping);
  const used = new Set(Object.values(mapping));
  const ignored = headers.filter((h, i) => h && !used.has(i));
  // Two columns with the same title need telling apart in the menu.
  const columnName = (h: string, i: number) =>
    dupes.includes(h) || !h ? `${h || 'Untitled'} (column ${i + 1})` : h;

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">
        <strong className="break-all text-navy-900">{file.name}</strong>:{' '}
        {pluralize(records.length, 'student')} found. We matched the columns for you; check them
        against the first three rows.
      </p>

      {file.garbled ? (
        <p className="flex gap-2.5 rounded-xl bg-marigold-50 px-3.5 py-3 text-sm text-ink-soft">
          <TriangleAlert className="mt-0.5 shrink-0 text-marigold-700" size={18} aria-hidden />
          <span>
            Some letters in this file look broken. Save it again as <strong>CSV UTF-8</strong> so
            names come through correctly.
          </span>
        </p>
      ) : null}
      {dupes.length > 0 ? (
        <p className="flex gap-2.5 rounded-xl bg-marigold-50 px-3.5 py-3 text-sm text-ink-soft">
          <TriangleAlert className="mt-0.5 shrink-0 text-marigold-700" size={18} aria-hidden />
          <span>
            Two columns are called {dupes.map((d) => `"${d}"`).join(', ')}. We used the first one;
            change it below if that is wrong.
          </span>
        </p>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {IMPORT_FIELDS.map((f, i) => {
          const column = mapping[f.key];
          const samples =
            column === null
              ? []
              : records
                  .slice(0, 3)
                  .map((r) => r.cells[column] ?? '')
                  .filter(Boolean);
          const required = 'required' in f && f.required;
          return (
            <div key={f.key} className="card card-pad rise" style={stagger(i)}>
              <Field label={f.label} required={required}>
                <Select
                  value={column ?? ''}
                  onChange={(e) =>
                    onMapping({
                      ...mapping,
                      [f.key]: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                >
                  <option value="">Not in my file</option>
                  {headers.map((h, idx) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the column position is its identity
                    <option key={idx} value={idx}>
                      {columnName(h, idx)}
                    </option>
                  ))}
                </Select>
              </Field>
              <p className="mt-2 min-h-5 text-[0.82rem] text-ink-soft">
                {column === null ? (
                  required ? (
                    <span className="font-semibold text-pen-700">Needed: choose a column.</span>
                  ) : (
                    'Left empty for every student.'
                  )
                ) : samples.length > 0 ? (
                  <>
                    <span className="font-semibold">Rows 1 to 3:</span> {samples.join(' · ')}
                  </>
                ) : (
                  'Empty in the first rows.'
                )}
              </p>
            </div>
          );
        })}
      </div>

      {ignored.length > 0 ? (
        <p className="text-sm text-ink-faint">
          Not used: {ignored.map((h) => `"${h}"`).join(', ')}.
        </p>
      ) : null}

      {problem ? (
        <p
          role="alert"
          className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
        >
          {problem}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-xl bg-pen-50 px-3.5 py-3 text-sm font-semibold text-pen-700"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3 pt-1">
        <Button
          size="lg"
          onClick={onContinue}
          disabled={problem !== null}
          loading={busy}
          className="flex-1 sm:flex-none"
        >
          Check {pluralize(records.length, 'row')}
        </Button>
        <Button size="lg" variant="ghost" onClick={onBack} disabled={busy}>
          Back
        </Button>
      </div>
    </div>
  );
}
