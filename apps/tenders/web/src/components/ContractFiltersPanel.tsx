import { Select, ToggleRow } from '@ui/components/form';
import { useValueRangeFilter } from '../hooks/useValueRangeFilter';
import type { DomainLookups } from '../hooks/useDomainLists';
import type { DomainLists, OfficialSearchRequirement } from '../types';
import { CNPJ_PAGE_LINK_LABEL, cnpjLinkPath } from '../utils/cnpj';
import { CONTRACT_VIGENCIES, CONTRACT_VIGENCY_LABELS, contractVigencyDates, contractYearOptions, withContractFilters, type ContractSearchState } from '../utils/contractFilters';
import { MAX_SUPPLIERS } from '../utils/contractSearchForm';
import { formatCnpj } from '../utils/labels';
import { MAX_AGENCIES } from '../utils/savedSearchForm';
import { CheckList } from './ChoicePickers';
import { FilterLocation, FilterPanel, FilterPeriod, FilterSection } from './FilterPanel';
import { LoadError, LoadingBlock } from './LoadStates';
import { MoneyField } from './MoneyField';
import { parseCnpj } from './SavedSearchFormDialog';
import { TagInput } from './TagInput';

interface ContractFiltersPanelProps {
  state: ContractSearchState;
  onChange: (next: ContractSearchState) => void;
  domains: {
    data: DomainLists | undefined;
    errorMessage: string | null;
    retry: () => void;
    retrying: boolean;
  };
  lookups: DomainLookups;
  todayIso: string;
  supplierLocked?: boolean;
  officialRequirements: readonly OfficialSearchRequirement[];
}

export function ContractFiltersPanel({ state, onChange, domains, lookups, todayIso, supplierLocked = false,
  officialRequirements }: ContractFiltersPanelProps) {
  const update = (changes: Partial<ContractSearchState>) => onChange(withContractFilters(state, changes));
  const locked = state.savedSearchId !== null;
  const { minDraft, setMinDraft, maxDraft, setMaxDraft, valueError, hasValueRange, commitValues } = useValueRangeFilter(state, update);
  const lists = domains.data;

  return (
    <FilterPanel advanced={<>
      {lists && <FilterSection title="Tipo de contrato">
        <CheckList label="Tipo de contrato" options={lists.contractTypes.map(({ id, name }) => ({ value: id, label: name }))}
          selected={state.contractTypes} onChange={(contractTypes) => update({ contractTypes })} />
      </FilterSection>}
      <ToggleRow label="Monitorados" checked={state.favoritesOnly} onChange={() => update({ favoritesOnly: !state.favoritesOnly })} />
    </>}>
      {locked && <p className="text-xs text-slate-600 dark:text-slate-300">
        Termos, localidade, categoria, valor, órgão e fornecedor seguem os critérios da busca salva.
      </p>}

      {lists ? (
        <FilterLocation lists={lists} lookups={lookups} value={state} onChange={update} locked={locked} required={false} />
      ) : domains.errorMessage ? (
        <LoadError title="Listas indisponíveis" message={domains.errorMessage} onRetry={domains.retry} retrying={domains.retrying} />
      ) : <LoadingBlock label="Carregando listas…" />}

      <FilterPeriod yearLabel="Ano do contrato" year={state.contractYear}
        years={contractYearOptions(todayIso, state.contractYear, state.vigency !== 'vigentes')}
        onYearChange={(contractYear) => update({ contractYear })}
        publication={{
          from: state.publishedFrom, to: state.publishedTo,
          onChange: (publishedFrom, publishedTo) => update({ publishedFrom, publishedTo }),
        }}
        deadline={{
          title: 'Vencimento', from: state.expiryFrom, to: state.expiryTo,
          onChange: (expiryFrom, expiryTo) => update({ expiryFrom, expiryTo }),
          error: contractVigencyDates(state, todayIso) === null ? 'O vencimento informado não se encaixa na vigência selecionada.' : undefined,
        }}
        required={officialRequirements.includes('publication')} />

      <FilterSection title="Órgão (CNPJ)" requiredHint={officialRequirements.includes('agency')
        ? 'Para consultar a fonte oficial, informe o CNPJ de um órgão.' : undefined}>
        <TagInput label="CNPJ do órgão" inputMode="numeric" values={state.agencyCnpjs} onChange={(agencyCnpjs) => update({ agencyCnpjs })}
          parse={parseCnpj} format={formatCnpj} linkFor={cnpjLinkPath} linkLabel={CNPJ_PAGE_LINK_LABEL}
          placeholder="00.000.000/0000-00 e Enter" maxItems={MAX_AGENCIES} maxItemsMessage={`Até ${MAX_AGENCIES} órgãos.`} disabled={locked} />
      </FilterSection>

      <FilterSection title="Vigência">
        <Select value={state.vigency} aria-label="Vigência" onChange={(event) => {
          const vigency = CONTRACT_VIGENCIES.find((option) => option === event.target.value);
          if (vigency) update({ vigency });
        }}>
          {CONTRACT_VIGENCIES.map((value) => <option key={value} value={value}>{CONTRACT_VIGENCY_LABELS[value]}</option>)}
        </Select>
      </FilterSection>

      {lists && <FilterSection title="Categoria">
        <CheckList label="Categoria" options={lists.contractCategories.map(({ id, name }) => ({ value: id, label: name }))}
          selected={state.categories} onChange={(categories) => update({ categories })} disabled={locked} />
      </FilterSection>}

      <FilterSection title="Fornecedor (CNPJ)">
        <TagInput label="CNPJ do fornecedor" inputMode="numeric" values={state.supplierCnpjs} onChange={(supplierCnpjs) => update({ supplierCnpjs })}
          parse={parseCnpj} format={formatCnpj} linkFor={cnpjLinkPath} linkLabel={CNPJ_PAGE_LINK_LABEL}
          placeholder="00.000.000/0000-00 e Enter" maxItems={MAX_SUPPLIERS} maxItemsMessage={`Até ${MAX_SUPPLIERS} fornecedores.`}
          disabled={locked || supplierLocked} />
      </FilterSection>

      <FilterSection title="Valor global" error={valueError}>
        <div className="grid grid-cols-2 gap-2">
          <MoneyField label="Valor mínimo" value={minDraft} onChange={setMinDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
          <MoneyField label="Valor máximo" value={maxDraft} onChange={setMaxDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
        </div>
        {hasValueRange && <ToggleRow label="Incluir contratos sem valor" checked={state.includeWithoutValue} disabled={locked}
          onChange={() => update({ includeWithoutValue: !state.includeWithoutValue })} />}
      </FilterSection>
    </FilterPanel>
  );
}
