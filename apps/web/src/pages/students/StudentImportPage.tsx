import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, unwrap } from '@/lib/api';
import { PageHeader } from '@/ui';
import { autoMap, prepareRows } from './csv';
import { type CreatedLogin, type ReviewRow, reviewRows } from './csvReview';
import { ImportDone } from './ImportDone';
import { ImportMapping } from './ImportMapping';
import { ImportReview } from './ImportReview';
import { IMPORT_STEPS, ImportStepper } from './ImportStepper';
import { ImportUpload, type LoadedFile } from './ImportUpload';
import type { ImportPayload, Mapping } from './importFields';

/** /students/import (owner): file, columns, check, logins. Nothing is saved before the last button of step 3. */
export default function StudentImportPage() {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [review, setReview] = useState<ReviewRow[] | null>(null);
  const [logins, setLogins] = useState<CreatedLogin[] | null>(null);

  const check = useMutation({
    mutationFn: (rows: ImportPayload[]) =>
      unwrap(api.students.import.preview.$post({ json: { rows } })),
  });

  // Move keyboard and screen-reader focus to the new step's heading.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (step > 1) heading.current?.focus();
  }, [step]);

  const startOver = () => {
    check.reset();
    setFile(null);
    setMapping(null);
    setReview(null);
    setLogins(null);
    setStep(1);
  };

  const runCheck = () => {
    if (!file || !mapping) return;
    const prepared = prepareRows(file.parsed, mapping);
    check.mutate(
      prepared.map((p) => p.payload),
      {
        onSuccess: (preview) => {
          setReview(reviewRows(prepared, preview));
          setStep(3);
        },
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Import students"
        highlight="Import"
        crumbs={[{ label: 'Students', to: '/students' }]}
        subtitle="Bring in the whole register from a spreadsheet instead of typing each student."
      />
      <div className="mx-auto max-w-3xl">
        <ImportStepper step={step} />
        <h2
          ref={heading}
          tabIndex={-1}
          className="mb-4 font-display text-2xl font-bold text-navy-900 outline-none"
        >
          {IMPORT_STEPS[step - 1]?.title}
        </h2>

        {step === 1 ? (
          <ImportUpload
            current={file}
            onLoaded={(f) => {
              check.reset();
              setFile(f);
              setMapping(autoMap(f.parsed.headers));
              setReview(null);
              setStep(2);
            }}
            onContinue={() => setStep(2)}
          />
        ) : null}

        {step === 2 && file && mapping ? (
          <ImportMapping
            file={file}
            mapping={mapping}
            onMapping={setMapping}
            onBack={() => setStep(1)}
            onContinue={runCheck}
            busy={check.isPending}
            error={check.isError ? errorMessage(check.error) : null}
          />
        ) : null}

        {step === 3 && file && review ? (
          <ImportReview
            parsed={file.parsed}
            review={review}
            onBack={() => setStep(2)}
            onDone={(l) => {
              setLogins(l);
              setStep(4);
            }}
          />
        ) : null}

        {step === 4 && logins ? <ImportDone logins={logins} onAnother={startOver} /> : null}
      </div>
    </>
  );
}
