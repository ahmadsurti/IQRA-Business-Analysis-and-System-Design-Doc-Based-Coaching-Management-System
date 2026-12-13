import { paiseToInput, parseRupees } from '@iqra/shared';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useState,
} from 'react';
import { cn } from '@/lib/format';

interface FieldCtx {
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}
const Ctx = createContext<FieldCtx>({});

/** Label + control + error/hint. The control (Input/Select/Textarea/MoneyInput) picks up id and aria wiring. */
export function Field({
  label,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="label">
        {label}
        {required ? <span className="text-pen-600"> *</span> : null}
      </label>
      <Ctx value={{ id, invalid: Boolean(error), describedBy }}>{children}</Ctx>
      {error ? (
        <p id={`${id}-err`} className="field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function aria(ctx: FieldCtx) {
  return {
    id: ctx.id,
    'aria-invalid': ctx.invalid || undefined,
    'aria-describedby': ctx.describedBy,
  };
}

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input className={cn('input', className)} {...aria(useContext(Ctx))} {...rest} />;
}
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <select className={cn('input', className)} {...aria(useContext(Ctx))} {...rest}>
      {children}
    </select>
  );
}
export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea className={cn('input', className)} {...aria(useContext(Ctx))} {...rest} />;
}

/** Rupee input. Value is paise (integer) or null; typing never produces floats. */
export function MoneyInput({
  value,
  onChange,
  placeholder = '0',
  className,
  disabled,
  autoFocus,
}: {
  value: number | null;
  onChange: (paise: number | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const ctx = useContext(Ctx);
  const [text, setText] = useState(value == null ? '' : paiseToInput(value));
  useEffect(() => {
    // Re-sync only when the parent changes the value to something the text does not already represent.
    setText((t) =>
      parseRupees(t) === value || (value == null && t === '')
        ? t
        : value == null
          ? ''
          : paiseToInput(value),
    );
  }, [value]);
  return (
    <div className="relative">
      <span
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-display text-lg font-bold text-ink-faint"
        aria-hidden
      >
        ₹
      </span>
      <input
        {...aria(ctx)}
        className={cn('input num pl-9 text-lg font-bold', className)}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        // biome-ignore lint/a11y/noAutofocus: the caller opts in, e.g. the amount on the payment screen
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => {
          const next = e.target.value.replace(/[^\d.,]/g, '');
          setText(next);
          onChange(next === '' ? null : parseRupees(next));
        }}
      />
    </div>
  );
}
