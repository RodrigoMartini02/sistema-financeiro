import { FilterPanel } from './FilterPanel';
import { useEffect, useState } from 'react';
import { Select, ToggleRow, inputBase } from '@ui/components/form';
import type { DomainLookups } from '../hooks/useDomainLists';
import type { DomainLists } from '../types';
import {
  CONTRACT_VIGENCIES,
  CONTRACT_VIGENCY_LABELS,
  contractYearOptions,
  withContractFilters,
  type ContractSearchState,
} from '../utils/contractFilters';
import { CNPJ_PAGE_LINK_LABEL, cnpjLinkPath } from '../utils/cnpj';
import { MAX_SUPPLIERS } from '../utils/contractSearchForm';
import { formatCnpj } from '../utils/labels';
import { decimalToReais, reaisToDecimal } from '../utils/money';
import { MAX_AGENCIES, MAX_MUNICIPALITIES, VALUE_RANGE_MESSAGE } from '../utils/savedSearchForm';
import { MAX_NUMBER_LENGTH, isValidNumberSearch } from '../utils/searchFilters';
import { CheckList, StatePicker } from './ChoicePickers';
import { FilterDateField } from './FilterDateField';
import { LoadError, LoadingBlock } from './LoadStates';
import { MoneyField } from './MoneyField';
import { MunicipalityPicker } from './MunicipalityPicker';
import { parseCnpj } from './SavedSearchFormDialog';
import { DATE_ORDER_MESSAGE, FilterSection, NUMBER_MESSAGE } from './SearchFiltersPanel';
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
}

/**
 * Filtros de "Contratos a vencer", como os de Editais: escolhas valem na hora;
 * valores, datas e número, ao sair do campo. Com busca salva, os critérios vêm
 * dela e ficam travados aqui; o tipo e os encerrados são só da tela e valem
 * também com ela.
 */
export function ContractFiltersPanel({ state, onChange, domains, lookups, todayIso, supplierLocked = false }: ContractFiltersPanelProps) {
  const update = (changes: Partial<ContractSearchState>) => onChange(withContractFilters(state, changes));
  const locked = state.savedSearchId !== null;

  const [minDraft, setMinDraft] = useState<number | null>(() => decimalToReais(state.minValue));
  const [maxDraft, setMaxDraft] = useState<number | null>(() => decimalToReais(state.maxValue));
  const [publishedError, setPublishedError] = useState<string | null>(null);
  const [expiryError, setExpiryError] = useState<string | null>(null);
  const [numberDraft, setNumberDraft] = useState(state.number);
  const [numberError, setNumberError] = useState<string | null>(null);

  // Filtro trocado de fora (chip, Limpar tudo): os rascunhos acompanham.
  useEffect(() => setMinDraft(decimalToReais(state.minValue)), [state.minValue]);
  useEffect(() => setMaxDraft(decimalToReais(state.maxValue)), [state.maxValue]);
  useEffect(() => setPublishedError(null), [state.publishedFrom, state.publishedTo]);
  useEffect(() => setExpiryError(null), [state.expiryFrom, state.expiryTo]);
  useEffect(() => {
    setNumberDraft(state.number);
    setNumberError(null);
  }, [state.number]);

  const valueError = minDraft !== null && maxDraft !== null && minDraft > maxDraft ? VALUE_RANGE_MESSAGE : null;
  const hasValueRange = state.minValue !== null || state.maxValue !== null;

  const commitValues = () => {
    if (valueError) return;
    const minValue = reaisToDecimal(minDraft);
    const maxValue = reaisToDecimal(maxDraft);
    if (minValue === state.minValue && maxValue === state.maxValue) return;
    const keepsRange = minValue !== null || maxValue !== null;
    update({ minValue, maxValue, includeWithoutValue: keepsRange && state.includeWithoutValue });
  };

  const commitPublished = (publishedFrom: string | null, publishedTo: string | null) => {
    if (publishedFrom && publishedTo && publishedFrom > publishedTo) {
      setPublishedError(DATE_ORDER_MESSAGE);
      return;
    }
    update({ publishedFrom, publishedTo });
  };

  const commitExpiry = (expiryFrom: string | null, expiryTo: string | null) => {
    if (expiryFrom && expiryTo && expiryFrom > expiryTo) {
      setExpiryError(DATE_ORDER_MESSAGE);
      return;
    }
    update({ expiryFrom, expiryTo });
  };

  // O número vale ao sair do campo ou com Enter; vazio tira o filtro.
  const commitNumber = () => {
    const number = numberDraft.trim();
    if (number !== '' && !isValidNumberSearch(number)) {
      setNumberError(NUMBER_MESSAGE);
      return;
    }
    setNumberError(null);
    if (number !== state.number) update({ number });
  };

  const domainLists = domains.data;

  return (
    <FilterPanel advanced={<>
      {domainLists && <FilterSection title="Tipo de contrato">
        <CheckList
          label="Tipo de contrato"
          options={domainLists.contractTypes.map((type) => ({ value: type.id, label: type.name }))}
          selected={state.contractTypes}
          onChange={(contractTypes) => update({ contractTypes })}
        />
      </FilterSection>}
      <FilterSection title="Número e ano" error={numberError}>
        <input
          type="text"
          aria-label="Número do contrato, processo ou número de controle"
          aria-invalid={Boolean(numberError) || undefined}
          value={numberDraft}
          maxLength={MAX_NUMBER_LENGTH}
          onChange={(event) => setNumberDraft(event.target.value)}
          onBlur={commitNumber}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
          placeholder="Número, processo ou controle"
          className={`${inputBase} ${numberError ? '!border-red-400' : ''}`}
        />
        <Select
          aria-label="Ano do contrato"
          value={state.contractYear === null ? '' : String(state.contractYear)}
          onChange={(event) => update({ contractYear: event.target.value ? Number(event.target.value) : null })}
        >
          <option value="">Qualquer ano</option>
          {contractYearOptions(todayIso, state.contractYear, state.vigency !== 'vigentes').map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </Select>
      </FilterSection>
      <FilterSection title="Publicação" error={publishedError}>
        <div className="tenders-date-range grid gap-2">
          <FilterDateField label="Publicação: de" caption="De" value={state.publishedFrom} onCommit={(iso) => commitPublished(iso, state.publishedTo)} />
          <FilterDateField label="Publicação: até" caption="Até" value={state.publishedTo} onCommit={(iso) => commitPublished(state.publishedFrom, iso)} />
        </div>
      </FilterSection>
      <FilterSection title="Órgão (CNPJ)">
        <TagInput
          label="CNPJ do órgão"
          inputMode="numeric"
          values={state.agencyCnpjs}
          onChange={(agencyCnpjs) => update({ agencyCnpjs })}
          parse={parseCnpj}
          format={formatCnpj}
          linkFor={cnpjLinkPath}
          linkLabel={CNPJ_PAGE_LINK_LABEL}
          placeholder="00.000.000/0000-00 e Enter"
          maxItems={MAX_AGENCIES}
          maxItemsMessage={`Até ${MAX_AGENCIES} órgãos.`}
          disabled={locked}
        />
      </FilterSection>
      <FilterSection title="Fornecedor (CNPJ)">
        <TagInput
          label="CNPJ do fornecedor"
          inputMode="numeric"
          values={state.supplierCnpjs}
          onChange={(supplierCnpjs) => update({ supplierCnpjs })}
          parse={parseCnpj}
          format={formatCnpj}
          linkFor={cnpjLinkPath}
          linkLabel={CNPJ_PAGE_LINK_LABEL}
          placeholder="00.000.000/0000-00 e Enter"
          maxItems={MAX_SUPPLIERS}
          maxItemsMessage={`Até ${MAX_SUPPLIERS} fornecedores.`}
          disabled={locked || supplierLocked}
        />
      </FilterSection>
    </>}>

      <FilterSection title="Vigência">
        <Select value={state.vigency} aria-label="Vigência" onChange={(event) => {
          const vigency = CONTRACT_VIGENCIES.find((value) => value === event.target.value);
          if (vigency) update({ vigency });
        }}>
          {CONTRACT_VIGENCIES.map((value) => <option key={value} value={value}>{CONTRACT_VIGENCY_LABELS[value]}</option>)}
        </Select>
      </FilterSection>
      <FilterSection title="Vencimento" error={expiryError}>
        <div className="tenders-date-range grid gap-2">
          <FilterDateField label="Vencimento: de" caption="De" value={state.expiryFrom} onCommit={(iso) => commitExpiry(iso, state.expiryTo)} />
          <FilterDateField label="Vencimento: até" caption="Até" value={state.expiryTo} onCommit={(iso) => commitExpiry(state.expiryFrom, iso)} />
        </div>
        <ToggleRow
          label="Monitorados"
          description="Contratos que você acompanha."
          checked={state.favoritesOnly}
          onChange={() => update({ favoritesOnly: !state.favoritesOnly })}
        />

      </FilterSection>

      {locked && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300">
          Termos, local, categoria, valor, órgão e fornecedor vêm da busca salva. Para mudar, edite a busca em Buscas salvas ou saia
          dela pelo chip acima dos resultados.
        </p>
      )}

      {domains.errorMessage ? (
        <LoadError title="Listas indisponíveis" message={domains.errorMessage} onRetry={domains.retry} retrying={domains.retrying} />
      ) : !domainLists ? (
        <LoadingBlock label="Carregando listas…" />
      ) : (
        <>
          <FilterSection title="UF / Município">
            <StatePicker label="UF" states={domainLists.states} selected={state.states} onChange={(states) => update({ states })} disabled={locked} />
            <MunicipalityPicker
              label="Município"
              municipalities={domainLists.municipalities}
              selected={state.municipalityCodes}
              onChange={(municipalityCodes) => update({ municipalityCodes })}
              nameOf={lookups.municipalityName}
              maxItems={MAX_MUNICIPALITIES}
              disabled={locked}
            />
          </FilterSection>

          <FilterSection title="Categoria">
            <CheckList
              label="Categoria"
              options={domainLists.contractCategories.map((category) => ({ value: category.id, label: category.name }))}
              selected={state.categories}
              onChange={(categories) => update({ categories })}
              disabled={locked}
            />
          </FilterSection>

        </>
      )}

      <FilterSection title="Valor global" error={valueError}>
        <div className="grid grid-cols-2 gap-2">
          <MoneyField label="Valor mínimo" value={minDraft} onChange={setMinDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
          <MoneyField label="Valor máximo" value={maxDraft} onChange={setMaxDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
        </div>
        <ToggleRow
          label="Incluir contratos sem valor"
          description={hasValueRange ? 'Os que não informam o valor também entram.' : 'Vale quando há valor mínimo ou máximo.'}
          checked={hasValueRange && state.includeWithoutValue}
          disabled={locked || !hasValueRange}
          onChange={() => update({ includeWithoutValue: !state.includeWithoutValue })}
        />
      </FilterSection>
    </FilterPanel>
  );
}
