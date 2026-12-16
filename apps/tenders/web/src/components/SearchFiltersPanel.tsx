import { ToggleRow } from '@ui/components/form';
import { useValueRangeFilter } from '../hooks/useValueRangeFilter';
import type { DomainLookups } from '../hooks/useDomainLists';
import { TRACKING_STATUSES, type DomainLists, type OfficialSearchRequirement } from '../types';
import { CNPJ_PAGE_LINK_LABEL, cnpjLinkPath } from '../utils/cnpj';
import { formatCnpj } from '../utils/labels';
import { MAX_AGENCIES } from '../utils/savedSearchForm';
import { purchaseYearOptions, withFilters, type SearchState } from '../utils/searchFilters';
import { CheckList } from './ChoicePickers';
import { FilterLocation, FilterPanel, FilterPeriod, FilterSection } from './FilterPanel';
import { LoadError, LoadingBlock } from './LoadStates';
import { MoneyField } from './MoneyField';
import { parseCnpj } from './SavedSearchFormDialog';
import { TagInput } from './TagInput';

interface SearchFiltersPanelProps {
  state: SearchState;
  onChange: (next: SearchState) => void;
  domains: {
    data: DomainLists | undefined;
    errorMessage: string | null;
    retry: () => void;
    retrying: boolean;
  };
  lookups: DomainLookups;
  todayIso: string;
  officialRequirements: readonly OfficialSearchRequirement[];
}

export function SearchFiltersPanel({ state, onChange, domains, lookups, todayIso, officialRequirements }: SearchFiltersPanelProps) {
  const update = (changes: Partial<SearchState>) => onChange(withFilters(state, changes));
  const locked = state.savedSearchId !== null;
  const { minDraft, setMinDraft, maxDraft, setMaxDraft, valueError, hasValueRange, commitValues } = useValueRangeFilter(state, update);
  const lists = domains.data;

  return (
    <FilterPanel advanced={
      <ToggleRow label="Em Meus editais" checked={state.trackingStatuses.length > 0 || state.favoritesOnly}
        onChange={() => update({ trackingStatuses: state.trackingStatuses.length || state.favoritesOnly ? [] : [...TRACKING_STATUSES], favoritesOnly: false })} />
    }>
      {locked && <p className="text-xs text-slate-600 dark:text-slate-300">
        Termos, localidade, modalidade, valor e órgão seguem os critérios da busca salva.
      </p>}

      {lists ? (
        <FilterLocation lists={lists} lookups={lookups} value={state} onChange={update} locked={locked}
          required={officialRequirements.includes('location')} />
      ) : domains.errorMessage ? (
        <LoadError title="Listas indisponíveis" message={domains.errorMessage} onRetry={domains.retry} retrying={domains.retrying} />
      ) : <LoadingBlock label="Carregando listas…" />}

      <FilterPeriod yearLabel="Ano da compra" year={state.purchaseYear}
        years={purchaseYearOptions(todayIso, state.purchaseYear, !state.openOnly)}
        onYearChange={(purchaseYear) => update({ purchaseYear })}
        publication={{
          from: state.publishedFrom, to: state.publishedTo,
          onChange: (publishedFrom, publishedTo) => update({ publishedFrom, publishedTo }),
        }}
        deadline={{
          title: 'Encerramento', from: state.closingFrom, to: state.closingTo,
          onChange: (closingFrom, closingTo) => update({ closingFrom, closingTo }),
        }}
        required={officialRequirements.includes('publication')} />

      <FilterSection title="Órgão (CNPJ)">
        <TagInput label="CNPJ do órgão" inputMode="numeric" values={state.agencyCnpjs} onChange={(agencyCnpjs) => update({ agencyCnpjs })}
          parse={parseCnpj} format={formatCnpj} linkFor={cnpjLinkPath} linkLabel={CNPJ_PAGE_LINK_LABEL}
          placeholder="00.000.000/0000-00 e Enter" maxItems={MAX_AGENCIES} maxItemsMessage={`Até ${MAX_AGENCIES} órgãos.`} disabled={locked} />
      </FilterSection>

      {lists && !state.openOnly && <FilterSection title="Situação">
        <CheckList label="Situação" options={lists.situations.map(({ id, name }) => ({ value: id, label: name }))}
          selected={state.situations} onChange={(situations) => update({ situations })} />
      </FilterSection>}

      {lists && <FilterSection title="Modalidade">
        <CheckList label="Modalidade" options={lists.modalities.map(({ id, name }) => ({ value: id, label: name }))}
          selected={state.modalities} onChange={(modalities) => update({ modalities })} disabled={locked} />
      </FilterSection>}

      <FilterSection title="Valor estimado" error={valueError}>
        <div className="grid grid-cols-2 gap-2">
          <MoneyField label="Valor mínimo" value={minDraft} onChange={setMinDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
          <MoneyField label="Valor máximo" value={maxDraft} onChange={setMaxDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
        </div>
        {hasValueRange && <ToggleRow label="Incluir editais sem valor" checked={state.includeWithoutValue} disabled={locked}
          onChange={() => update({ includeWithoutValue: !state.includeWithoutValue })} />}
      </FilterSection>
    </FilterPanel>
  );
}
