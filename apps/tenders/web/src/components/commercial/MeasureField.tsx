import { useState } from 'react';
import { formatMeasure, parseMeasure } from '../../utils/pricingNumbers';
import { control, Field } from './Kit';

type Props = {
  label: string;
  value?: number | null;
  change: (value: number | null) => void;
  digits?: 0 | 2 | 4;
  max?: number;
  required?: boolean;
  positive?: boolean;
  hideLabel?: boolean;
  description?: string;
};

export function MeasureField({
  label,
  value,
  change,
  digits = 0,
  max = digits ? 999999999999999 : 2147483647,
  required,
  positive,
  hideLabel,
  description,
}: Props) {
  const [draft, setDraft] = useState<string>();
  const invalid = draft !== undefined && parseMeasure(draft, digits, max) === undefined;
  const problem = invalid
    ? 'Confira o formato e o limite do campo.'
    : positive && value === 0
      ? 'Informe um valor positivo.'
      : '';
  return (
    <Field label={hideLabel ? '' : label}>
      <input
        className={control}
        aria-label={label}
        aria-description={description}
        inputMode={digits ? 'decimal' : 'numeric'}
        maxLength={24}
        required={required}
        value={draft ?? formatMeasure(value, digits)}
        aria-invalid={!!problem}
        ref={(input) => input?.setCustomValidity(problem)}
        onBlur={() => {
          if (!invalid) setDraft(undefined);
        }}
        onChange={(event) => {
          const raw = event.target.value.trim();
          setDraft(raw);
          change(parseMeasure(raw, digits, max) ?? null);
        }}
      />
      {problem && (
        <span role="alert" className="text-xs text-red-700 dark:text-red-300">
          {problem}
        </span>
      )}
    </Field>
  );
}
