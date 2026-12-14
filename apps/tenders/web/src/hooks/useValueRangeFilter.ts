import { useEffect, useState } from 'react';
import { decimalToReais, reaisToDecimal } from '../utils/money';
import { VALUE_RANGE_MESSAGE } from '../utils/savedSearchForm';

interface ValueRange {
  minValue: string | null;
  maxValue: string | null;
  includeWithoutValue: boolean;
}

export function useValueRangeFilter({ minValue, maxValue, includeWithoutValue }: ValueRange, update: (range: ValueRange) => void) {
  const [minDraft, setMinDraft] = useState(() => decimalToReais(minValue));
  const [maxDraft, setMaxDraft] = useState(() => decimalToReais(maxValue));
  useEffect(() => setMinDraft(decimalToReais(minValue)), [minValue]);
  useEffect(() => setMaxDraft(decimalToReais(maxValue)), [maxValue]);

  const valueError = minDraft !== null && maxDraft !== null && minDraft > maxDraft ? VALUE_RANGE_MESSAGE : null;
  const hasValueRange = minValue !== null || maxValue !== null;
  const commitValues = () => {
    if (valueError) return;
    const nextMin = reaisToDecimal(minDraft);
    const nextMax = reaisToDecimal(maxDraft);
    if (nextMin === minValue && nextMax === maxValue) return;
    const keepsRange = nextMin !== null || nextMax !== null;
    update({ minValue: nextMin, maxValue: nextMax, includeWithoutValue: keepsRange && includeWithoutValue });
  };

  return { minDraft, setMinDraft, maxDraft, setMaxDraft, valueError, hasValueRange, commitValues };
}
