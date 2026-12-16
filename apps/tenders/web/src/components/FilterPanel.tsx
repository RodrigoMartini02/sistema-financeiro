import { useId, type ReactNode } from 'react';
import { Select } from '@ui/components/form';
import type { DomainLookups } from '../hooks/useDomainLists';
import type { DomainLists } from '../types';
import { MAX_MUNICIPALITIES } from '../utils/savedSearchForm';
import { FilterDateField } from './FilterDateField';
import { MunicipalityPicker } from './MunicipalityPicker';

export function FilterPanel({ children, advanced }: { children: ReactNode; advanced: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-3">
      {children}
      <details className="rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700">
        <summary className="cursor-pointer text-sm font-medium text-slate-700 dark:text-slate-200">Mais filtros</summary>
        <div className="mt-3 grid gap-3">{advanced}</div>
      </details>
    </div>
  );
}

export function FilterSection({ title, children, error, requiredHint }: {
  title: string;
  children: ReactNode;
  error?: string | false | null;
  requiredHint?: string;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} aria-describedby={requiredHint ? `${headingId}-hint` : undefined} className="grid min-w-0 gap-1.5">
      <h3 id={headingId} className="text-xs font-medium text-slate-700 dark:text-slate-300">
        {title}{requiredHint && <span aria-hidden="true" className="ml-1 text-red-600 dark:text-red-400">*</span>}
      </h3>
      {requiredHint && <p id={`${headingId}-hint`} className="text-xs text-slate-600 dark:text-slate-300">{requiredHint}</p>}
      {children}
      {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error}</p>}
    </section>
  );
}

interface Geography {
  states: string[];
  municipalityCodes: string[];
}

export function FilterLocation({ lists, lookups, value, onChange, locked, required }: {
  lists: DomainLists;
  lookups: DomainLookups;
  value: Geography;
  onChange: (changes: Partial<Geography>) => void;
  locked: boolean;
  required: boolean;
}) {
  return (
    <FilterSection title="Localidade"
      requiredHint={required ? 'Para consultar a fonte oficial, selecione uma UF ou um município, ou informe o CNPJ do órgão.' : undefined}>
      <MunicipalityPicker label="UF ou município" municipalities={lists.municipalities}
        selected={value.municipalityCodes} onChange={(municipalityCodes) => onChange({ municipalityCodes })}
        nameOf={lookups.municipalityName} maxItems={MAX_MUNICIPALITIES} disabled={locked}
        states={{ options: lists.states, selected: value.states, onChange: (states) => onChange({ states }) }} />
    </FilterSection>
  );
}

interface DateRange {
  title: string;
  from: string | null;
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
  error?: string;
}

function DateRangeFilter({ title, from, to, onChange, error }: DateRange) {
  return (
    <FilterSection title={title} error={from && to && from > to ? 'A data inicial não pode ser depois da final.' : error}>
      <div className="grid grid-cols-2 gap-2">
        <FilterDateField label={`${title}: de`} caption="De" value={from} onCommit={(iso) => onChange(iso, to)} />
        <FilterDateField label={`${title}: até`} caption="Até" value={to} onCommit={(iso) => onChange(from, iso)} />
      </div>
    </FilterSection>
  );
}

export function FilterPeriod({ yearLabel, year, years, onYearChange, publication, deadline, required }: {
  yearLabel: string;
  year: number | null;
  years: number[];
  onYearChange: (year: number | null) => void;
  publication: Omit<DateRange, 'title'>;
  deadline: DateRange;
  required: boolean;
}) {
  return (
    <FilterSection title="Período"
      requiredHint={required ? 'Para consultar a fonte oficial, informe o ano ou um intervalo de publicação de até um ano.' : undefined}>
      <label className="grid gap-1 text-xs text-slate-600 dark:text-slate-300">
        {yearLabel}
        <Select aria-label={yearLabel} value={year ?? ''}
          onChange={(event) => onYearChange(event.target.value ? Number(event.target.value) : null)}>
          <option value="">Qualquer ano</option>
          {years.map((option) => <option key={option} value={option}>{option}</option>)}
        </Select>
      </label>
      <DateRangeFilter title="Publicação" {...publication} />
      <DateRangeFilter {...deadline} />
    </FilterSection>
  );
}
