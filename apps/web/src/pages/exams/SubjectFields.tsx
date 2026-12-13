import type { examSchema } from '@iqra/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import type { z } from 'zod';
import { pluralize } from '@/lib/format';
import { Button, Input } from '@/ui';
import { formatMarks } from './resultsView';

export type ExamFormValues = z.input<typeof examSchema>;

const SUGGESTIONS = ['Maths', 'Science', 'English', 'Hindi', 'Gujarati', 'Social Science'];
const DEFAULT_MAX = 100;
const MAX_SUBJECTS = 12;

/** Zod's own wording for a wrong number ("Too small: expected number to be >=1") is not for a teacher. */
const plain = (message?: string) => {
  if (message === 'Subject name') return 'Enter the subject name';
  return message && /^(Invalid input|Too (small|big))/.test(message)
    ? 'Use a whole number from 1 to 1000'
    : message;
};

/**
 * The subjects of an exam: a name and a maximum each. Quick-add chips fill the common ones, and a new row
 * starts with the previous row's maximum because most tests are out of the same number in every subject.
 */
export function SubjectFields() {
  const {
    control,
    register,
    setValue,
    watch,
    formState: { errors },
  } = useFormContext<ExamFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'subjects' });
  const subjects = watch('subjects');

  const taken = subjects.map((s) => s.name.trim().toLowerCase());
  const suggestions = SUGGESTIONS.filter((name) => !taken.includes(name.toLowerCase()));
  const total = subjects.reduce(
    (sum, s) => sum + (Number.isFinite(s.maxMarks) ? s.maxMarks : 0),
    0,
  );
  const full = fields.length >= MAX_SUBJECTS;

  const lastMax = subjects.at(-1)?.maxMarks;
  const nextMax = lastMax && Number.isFinite(lastMax) && lastMax > 0 ? lastMax : DEFAULT_MAX;

  const addSuggestion = (name: string) => {
    const blank = taken.indexOf('');
    if (blank >= 0) setValue(`subjects.${blank}.name`, name, { shouldDirty: true });
    else if (!full) append({ name, maxMarks: nextMax }, { shouldFocus: false });
  };

  return (
    <fieldset>
      <legend className="font-display text-xl font-bold text-navy-900">Subjects</legend>
      <p className="field-hint">
        Each subject has its own maximum. Marks are entered subject by subject.
      </p>

      {suggestions.length > 0 && !full ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="eyebrow">Quick add</span>
          {suggestions.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => addSuggestion(name)}
              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line-strong bg-card px-3.5 text-[0.85rem] font-bold text-navy-700 transition duration-150 hover:bg-marigold-50 hover:border-marigold-300 active:scale-95"
            >
              <Plus size={15} strokeWidth={3} aria-hidden />
              {name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_6.5rem_2.75rem] gap-2" aria-hidden>
        <span className="eyebrow">Subject</span>
        <span className="eyebrow">Out of</span>
      </div>
      <ul className="mt-1.5 space-y-2.5">
        {fields.map((field, i) => {
          const nameError = plain(errors.subjects?.[i]?.name?.message);
          const maxError = plain(errors.subjects?.[i]?.maxMarks?.message);
          return (
            <li key={field.id} className="rise">
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.75rem] items-center gap-2">
                <Input
                  aria-label={`Subject ${i + 1} name`}
                  aria-invalid={nameError ? true : undefined}
                  placeholder="e.g. Maths"
                  autoComplete="off"
                  maxLength={40}
                  {...register(`subjects.${i}.name`)}
                />
                <Input
                  aria-label={`Subject ${i + 1} maximum marks`}
                  aria-invalid={maxError ? true : undefined}
                  inputMode="numeric"
                  autoComplete="off"
                  className="num text-center font-bold"
                  {...register(`subjects.${i}.maxMarks`, { valueAsNumber: true })}
                />
                <Button
                  variant="ghost"
                  icon
                  aria-label={`Remove subject ${i + 1}`}
                  disabled={fields.length === 1}
                  onClick={() => remove(i)}
                >
                  <Trash2 size={18} aria-hidden />
                </Button>
              </div>
              {nameError || maxError ? (
                <p className="field-error" role="alert">
                  {nameError ?? maxError}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {typeof errors.subjects?.message === 'string' ? (
        <p className="field-error" role="alert">
          {errors.subjects.message}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="secondary"
          disabled={full}
          onClick={() => append({ name: '', maxMarks: nextMax })}
        >
          <Plus size={18} aria-hidden /> Add another subject
        </Button>
        <p className="text-[0.85rem] font-semibold text-ink-soft" aria-live="polite">
          {pluralize(fields.length, 'subject')} · <span className="num">{formatMarks(total)}</span>{' '}
          marks in all
        </p>
      </div>
    </fieldset>
  );
}
