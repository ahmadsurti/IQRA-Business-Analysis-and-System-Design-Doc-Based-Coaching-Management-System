import type { studentUpdateSchema } from '@iqra/shared';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import type { z } from 'zod';
import { cn } from '@/lib/format';
import { Field, Input, Select, Textarea } from '@/ui';

/** The fields the "new student" form and the edit sheet have in common (every key is optional in the update schema). */
export type StudentFieldValues = z.input<typeof studentUpdateSchema>;

export function Group({
  title,
  hint,
  plain,
  children,
}: {
  title: string;
  hint?: string;
  /** No card around it: for use inside a sheet. */
  plain?: boolean;
  children: ReactNode;
}) {
  const Heading = plain ? 'h3' : 'h2';
  return (
    <fieldset
      className={cn(
        'min-w-0',
        plain ? 'border-line pt-5 first:pt-0 not-first:border-t' : 'card card-pad',
      )}
    >
      {/* Floated so the legend sits inside the card instead of straddling its border. */}
      <legend className="float-left w-full">
        <Heading className="font-display text-xl font-bold text-navy-900">{title}</Heading>
      </legend>
      <div className="clear-both">
        {hint ? <p className="mt-0.5 text-[0.85rem] text-ink-soft">{hint}</p> : null}
        <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
      </div>
    </fieldset>
  );
}

const PRIMARY = [
  { value: 'father', label: 'Father' },
  { value: 'mother', label: 'Mother' },
] as const;

/** Student details and guardian contacts. Must be rendered inside a react-hook-form <FormProvider>. */
export function StudentFields({ plain }: { plain?: boolean }) {
  const {
    register,
    formState: { errors },
  } = useFormContext<StudentFieldValues>();
  return (
    <>
      <Group title="Student" plain={plain}>
        <Field label="Full name" required error={errors.name?.message} className="sm:col-span-2">
          <Input autoComplete="off" placeholder="Aarav Sharma" {...register('name')} />
        </Field>
        <Field label="Gender" error={errors.gender?.message}>
          <Select {...register('gender')}>
            <option value="">Not specified</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Date of birth" error={errors.dob?.message}>
          <Input type="date" {...register('dob')} />
        </Field>
        <Field label="School" error={errors.school?.message} className="sm:col-span-2">
          <Input autoComplete="off" {...register('school')} />
        </Field>
      </Group>

      <Group
        plain={plain}
        title="Guardian & contact"
        hint="At least one phone number is needed. Fee reminders and logins go to the main contact."
      >
        <Field label="Father's name" error={errors.fatherName?.message}>
          <Input autoComplete="off" {...register('fatherName')} />
        </Field>
        <Field label="Father's phone" error={errors.fatherPhone?.message}>
          <Input type="tel" inputMode="tel" autoComplete="off" {...register('fatherPhone')} />
        </Field>
        <Field label="Mother's name" error={errors.motherName?.message}>
          <Input autoComplete="off" {...register('motherName')} />
        </Field>
        <Field label="Mother's phone" error={errors.motherPhone?.message}>
          <Input type="tel" inputMode="tel" autoComplete="off" {...register('motherPhone')} />
        </Field>
        <Field label="Alternate phone" error={errors.altPhone?.message} className="sm:col-span-2">
          <Input type="tel" inputMode="tel" autoComplete="off" {...register('altPhone')} />
        </Field>

        <fieldset className="sm:col-span-2">
          <legend className="label">Main contact</legend>
          <div className="grid grid-cols-2 gap-2">
            {PRIMARY.map((p) => (
              <label
                key={p.value}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-3.5 transition hover:bg-navy-50 has-checked:border-navy-800 has-checked:bg-navy-50 has-checked:ring-2 has-checked:ring-navy-800 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-marigold-500"
              >
                <input
                  type="radio"
                  value={p.value}
                  className="peer sr-only"
                  {...register('primaryContact')}
                />
                <span className="grid size-5 shrink-0 place-items-center rounded-full border-2 border-line-strong text-white peer-checked:border-navy-800 peer-checked:bg-navy-800 [&>svg]:opacity-0 peer-checked:[&>svg]:opacity-100">
                  <Check size={12} strokeWidth={3} aria-hidden />
                </span>
                <span className="text-[0.95rem] font-bold text-navy-900">{p.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field label="Address" error={errors.address?.message} className="sm:col-span-2">
          <Textarea rows={2} {...register('address')} />
        </Field>
        <Field
          label="Private notes"
          error={errors.notes?.message}
          hint="Only the institute sees these."
          className="sm:col-span-2"
        >
          <Textarea rows={2} {...register('notes')} />
        </Field>
      </Group>
    </>
  );
}
