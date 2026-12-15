import { useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@ui/components/button';
import { FloatingPanel } from '@ui/components/FloatingPanel';
import { Select, ToggleRow } from '@ui/components/form';
import type { DomainLookups } from '../hooks/useDomainLists';
import { useValueRangeFilter } from '../hooks/useValueRangeFilter';
import type { DomainLists } from '../types';
import { CNPJ_PAGE_LINK_LABEL, cnpjLinkPath } from '../utils/cnpj';
import { dateRangeLabel, formatCnpj } from '../utils/labels';
import { decimalToReais } from '../utils/money';
import { MAX_AGENCIES, MAX_MUNICIPALITIES } from '../utils/savedSearchForm';
import {
  CLOSING_SHORTCUT_DAYS,
  PROPOSAL_STATUS_LABELS,
  activeClosingShortcut,
  closingWithinDays,
  purchaseYearOptions,
  withFilters,
  type NoticeProposalStatus,
  type SearchState,
} from '../utils/searchFilters';
import { CheckList, StatePicker } from './ChoicePickers';
import { FilterDateField } from './FilterDateField';
import { LoadError, LoadingBlock } from './LoadStates';
import { MoneyField } from './MoneyField';
import { MunicipalityPicker } from './MunicipalityPicker';
import { parseCnpj } from './SavedSearchFormDialog';
import { TagInput } from './TagInput';

export const DATE_ORDER_MESSAGE = 'A data inicial não pode ser depois da final.';
export const NUMBER_MESSAGE = 'Informe ao menos um número.';

export function FilterSection({ title, children, error }: { title: string; children: ReactNode; error?: string | null }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="grid grid-cols-1 gap-2">
      <h3 id={headingId} className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {title}
      </h3>
      {children}
      {error && <p role="alert" className="text-[11px] font-medium text-[#dc2626]">{error}</p>}
    </section>
  );
}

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
}

const FILTER_LABELS = {
  location: 'Localidade',
  period: 'Período',
  proposal: 'Situação',
  modality: 'Modalidade',
  advanced: 'Mais filtros',
} as const;

type FilterGroup = keyof typeof FILTER_LABELS;

function selectionSummary(labels: string[]) {
  if (labels.length === 0) return undefined;
  return labels.length === 1 ? labels[0] : `${labels[0]} +${labels.length - 1}`;
}

function FilterControl({ label, summary, open, onOpen, onClose, onApply, invalid, children }: {
  label: string;
  summary?: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onApply: () => void;
  invalid: boolean;
  children: ReactNode;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const finish = (action: () => void) => {
    action();
    anchor.current?.focus();
  };

  return (
    <div className="min-w-0 max-w-full">
      <button ref={anchor} type="button" aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={open ? onClose : onOpen}
        className={`ui-button inline-flex h-9 max-w-full items-center gap-2 rounded-xl border bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:bg-slate-800 dark:text-slate-200 ${summary ? 'border-brand-500' : 'border-slate-300 dark:border-slate-600'}`}
      >
        <span className="shrink-0">{label}</span>
        {summary && <span className="max-w-48 truncate text-brand-700 dark:text-brand-200" title={summary}>{summary}</span>}
        <ChevronDown size={14} className="shrink-0" aria-hidden="true" />
      </button>
      <FloatingPanel open={open} anchorRef={anchor} onClose={onClose} label={label} width={384}>
        <div id={panelId} className="grid gap-3">
          {children}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-600">
            <Button type="button" variant="ghost" size="sm" onClick={() => finish(onClose)}>Cancelar</Button>
            <Button type="button" size="sm" disabled={invalid} onClick={() => finish(onApply)}>Aplicar</Button>
          </div>
        </div>
      </FloatingPanel>
    </div>
  );
}

function ProposalOptions({ state, update }: { state: SearchState; update: (changes: Partial<SearchState>) => void }) {
  const options: Array<{ value: NoticeProposalStatus | null; label: string }> = [
    { value: null, label: 'Todas' },
    { value: 'receiving', label: PROPOSAL_STATUS_LABELS.receiving },
    { value: 'closed', label: PROPOSAL_STATUS_LABELS.closed },
  ];
  const radioName = useId();

  return (
    <fieldset className="grid gap-1">
      <legend className="sr-only">Prazo para propostas</legend>
      {options.map(({ value, label }) => (
        <label key={label} className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-700">
          <input type="radio" name={radioName} checked={!state.openOnly && state.proposalStatus === value}
            className="accent-brand-600"
            onChange={() => update({ proposalStatus: value, openOnly: false, includeClosingSoon: false })}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

function RangeFilter({ title, from, to, onChange }: {
  title: string;
  from: string | null;
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
}) {
  return (
    <FilterSection title={title} error={from && to && from > to ? DATE_ORDER_MESSAGE : null}>
      <div className="tenders-date-range grid gap-2 sm:grid-cols-2">
        <FilterDateField label={`${title}: de`} caption="De" value={from} onCommit={(value) => onChange(value, to)} />
        <FilterDateField label={`${title}: até`} caption="Até" value={to} onCommit={(value) => onChange(from, value)} />
      </div>
    </FilterSection>
  );
}

export function SearchFiltersPanel({ state, onChange, domains, lookups, todayIso }: SearchFiltersPanelProps) {
  const [active, setActive] = useState<FilterGroup | null>(null);
  const [draft, setDraft] = useState(state);
  const update = (changes: Partial<SearchState>) => setDraft((previous) => withFilters(previous, changes));
  const { minDraft, setMinDraft, maxDraft, setMaxDraft, valueError, hasValueRange, commitValues } = useValueRangeFilter(draft, update);
  const close = () => setActive(null);
  const apply = () => {
    close();
    if (draft !== state) onChange(draft);
  };
  const locked = state.savedSearchId !== null;
  const lists = domains.data;
  const pendingLists = domains.errorMessage
    ? <LoadError title="Listas indisponíveis" message={domains.errorMessage} onRetry={domains.retry} retrying={domains.retrying} />
    : <LoadingBlock label="Carregando listas…" />;
  const shortcut = activeClosingShortcut(draft, todayIso);
  const invalidPeriod = Boolean(
    (draft.publishedFrom && draft.publishedTo && draft.publishedFrom > draft.publishedTo) ||
    (draft.closingFrom && draft.closingTo && draft.closingFrom > draft.closingTo),
  );

  const published = dateRangeLabel(state.publishedFrom, state.publishedTo);
  const closing = dateRangeLabel(state.closingFrom, state.closingTo);
  const period = [
    ...(state.purchaseYear === null ? [] : [String(state.purchaseYear)]),
    ...(published ? [`Publicação ${published}`] : []),
    ...(closing ? [`Encerramento ${closing}`] : []),
  ];
  const advancedCount = state.agencyCnpjs.length + state.situations.length + Number(state.minValue !== null || state.maxValue !== null);
  const summaries: Record<FilterGroup, string | undefined> = {
    location: locked ? 'Busca salva' : selectionSummary([
      ...state.municipalityCodes.map((code) => lookups.municipalityName(code) ?? code),
      ...state.states,
    ]),
    period: selectionSummary(period),
    proposal: state.proposalStatus ? PROPOSAL_STATUS_LABELS[state.proposalStatus] : state.openOnly ? 'Só editais abertos' : undefined,
    modality: locked ? 'Busca salva' : selectionSummary(state.modalities.map((id) => lookups.modalityName(id) ?? String(id))),
    advanced: advancedCount ? String(advancedCount) : undefined,
  };

  const panels: Record<FilterGroup, ReactNode> = {
    location: lists ? (
      <>
        <FilterSection title="UF">
          <StatePicker label="UF" states={lists.states} selected={draft.states} onChange={(states) => update({ states })} disabled={locked} />
        </FilterSection>
        <FilterSection title="Município">
          <MunicipalityPicker label="Município" municipalities={lists.municipalities} selected={draft.municipalityCodes}
            onChange={(municipalityCodes) => update({ municipalityCodes })} nameOf={lookups.municipalityName}
            maxItems={MAX_MUNICIPALITIES} disabled={locked} />
        </FilterSection>
      </>
    ) : pendingLists,
    period: (
      <>
        <FilterSection title="Ano da compra">
          <Select aria-label="Ano da compra" value={draft.purchaseYear ?? ''}
            onChange={(event) => update({ purchaseYear: event.target.value ? Number(event.target.value) : null })}>
            <option value="">Qualquer ano</option>
            {purchaseYearOptions(todayIso, draft.purchaseYear, true).map((year) => <option key={year} value={year}>{year}</option>)}
          </Select>
        </FilterSection>
        <RangeFilter title="Publicação" from={draft.publishedFrom} to={draft.publishedTo}
          onChange={(publishedFrom, publishedTo) => update({ publishedFrom, publishedTo })} />
        <RangeFilter title="Encerramento" from={draft.closingFrom} to={draft.closingTo}
          onChange={(closingFrom, closingTo) => update({ closingFrom, closingTo })} />
        <div role="group" aria-label="Encerramento nos próximos dias" className="flex flex-wrap gap-1.5">
          {CLOSING_SHORTCUT_DAYS.map((days) => (
            <Button key={days} type="button" variant={shortcut === days ? 'primary' : 'secondary'} size="sm"
              aria-pressed={shortcut === days}
              onClick={() => update(shortcut === days ? { closingFrom: null, closingTo: null } : closingWithinDays(days, todayIso))}>
              Próximos {days} dias
            </Button>
          ))}
        </div>
      </>
    ),
    proposal: <ProposalOptions state={draft} update={update} />,
    modality: lists ? (
      <CheckList label="Modalidade" options={lists.modalities.map(({ id, name }) => ({ value: id, label: name }))}
        selected={draft.modalities} onChange={(modalities) => update({ modalities })} disabled={locked} />
    ) : pendingLists,
    advanced: (
      <>
        {locked && <p className="text-xs text-slate-600 dark:text-slate-300">O órgão e o valor seguem os critérios da busca salva.</p>}
        <FilterSection title="Órgão (CNPJ)">
          <TagInput label="CNPJ do órgão" inputMode="numeric" values={draft.agencyCnpjs} onChange={(agencyCnpjs) => update({ agencyCnpjs })}
            parse={parseCnpj} format={formatCnpj} linkFor={cnpjLinkPath} linkLabel={CNPJ_PAGE_LINK_LABEL}
            placeholder="00.000.000/0000-00 e Enter" maxItems={MAX_AGENCIES} maxItemsMessage={`Até ${MAX_AGENCIES} órgãos.`} disabled={locked} />
        </FilterSection>
        <FilterSection title="Valor estimado" error={valueError}>
          <div className="grid grid-cols-2 gap-2">
            <MoneyField label="Valor mínimo" value={minDraft} onChange={setMinDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
            <MoneyField label="Valor máximo" value={maxDraft} onChange={setMaxDraft} onBlur={commitValues} invalid={Boolean(valueError)} disabled={locked} />
          </div>
          {hasValueRange && <ToggleRow label="Incluir editais sem valor" checked={draft.includeWithoutValue}
            disabled={locked} onChange={() => update({ includeWithoutValue: !draft.includeWithoutValue })} />}
        </FilterSection>
        <FilterSection title="Situação administrativa">
          {lists ? (
            <CheckList label="Situação administrativa" options={lists.situations.map(({ id, name }) => ({ value: id, label: name }))}
              selected={draft.situations} onChange={(situations) => update({ situations })} disabled={draft.openOnly} />
          ) : pendingLists}
        </FilterSection>
      </>
    ),
  };

  return (
    <div role="group" aria-label="Filtros de editais" className="flex min-w-0 flex-wrap items-center gap-2 dark:[&_[data-floating-panel]]:border-slate-600 dark:[&_[data-floating-panel]]:bg-slate-800">
      {(Object.keys(FILTER_LABELS) as FilterGroup[]).map((group) => (
        <FilterControl key={group} label={FILTER_LABELS[group]} summary={summaries[group]} open={active === group}
          onOpen={() => {
            setDraft(state);
            setMinDraft(decimalToReais(state.minValue));
            setMaxDraft(decimalToReais(state.maxValue));
            setActive(group);
          }}
          onClose={close} onApply={apply}
          invalid={group === 'period' ? invalidPeriod : group === 'advanced' && Boolean(valueError)}>
          {panels[group]}
        </FilterControl>
      ))}
    </div>
  );
}
