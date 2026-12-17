import { useQuery } from '@tanstack/react-query';
import { commercialGet, commercialKey } from '../../services/commercial';
import { formatIsoDate } from '../../utils/dates';
import { money } from '../documents/money';
import { control, Field } from './Kit';
import type { PriceSummary, PriceSheet } from '../../../../api/src/services/commercialPricing';
export type {
  PriceSheet,
  PriceSummary,
  SheetInput,
  PriceRules,
  Simulation,
  SimulationInput,
  Component,
} from '../../../../api/src/services/commercialPricing';

export const currency = (value: number | null) => (value === null ? 'Pendente' : money(BigInt(value)));
export const sheetKey = (table: Pick<PriceSummary, 'id' | 'version'>) => table.id + '/' + table.version;
export const sheetLabel = (table: PriceSummary) =>
  table.name +
  ' · v' +
  table.version +
  ' · ' +
  formatIsoDate(table.start) +
  (table.end ? ' a ' + formatIsoDate(table.end) : ' em diante');
export function useSheets(account: number, date?: string) {
  return useQuery({
    queryKey: [...commercialKey(account), 'prices', date ?? 'all'],
    queryFn: ({ signal }) => commercialGet<PriceSummary[]>('prices' + (date ? '?date=' + date : ''), signal),
    enabled: date !== '',
  });
}
export function useSheet(account: number, key: string) {
  return useQuery({
    queryKey: [...commercialKey(account), 'sheet', key],
    queryFn: ({ signal }) => commercialGet<PriceSheet>('prices/' + key, signal),
    enabled: !!key,
  });
}

export function DecimalField({
  label,
  value,
  change,
  digits = 2,
  required = false,
  allowZero = false,
  max = 99999999999,
}: {
  label: string;
  value: number | null;
  change: (value: number | null) => void;
  digits?: number;
  required?: boolean;
  allowZero?: boolean;
  max?: number;
}) {
  const scale = 10 ** digits;
  return (
    <Field label={label}>
      <input
        className={control}
        type="number"
        inputMode="decimal"
        required={required}
        min={allowZero ? 0 : 1 / scale}
        max={max / scale}
        step={1 / scale}
        value={value === null ? '' : value / scale}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') return change(null);
          const [integer, fraction = ''] = raw.split('.');
          if (/^\d+(\.\d*)?$/.test(raw) && fraction.length <= digits)
            change(Number(integer) * scale + Number(fraction.padEnd(digits, '0')));
        }}
      />
    </Field>
  );
}
export function CountField({
  label,
  value,
  change,
  max = 2147483647,
  min = 0,
  required = false,
}: {
  label: string;
  value: number | null;
  change: (value: number | null) => void;
  min?: number;
  max?: number;
  required?: boolean;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={min}
        max={max}
        step={1}
        className={control}
        required={required}
        value={value ?? ''}
        onChange={(e) => change(e.target.value === '' ? null : e.target.valueAsNumber)}
      />
    </Field>
  );
}
