import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, Loader2, Search, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Drawer } from '@ui/components/drawer';
import { EmptyState } from '@ui/components/EmptyState';
import { Select, ToggleGroup } from '@ui/components/form';
import { getLocalTodayIso } from '@ui/utils/date';
import { ContractCard } from '../components/ContractCard';
import { ContractDetailView } from '../components/ContractDetailView';
import { ContractFiltersPanel } from '../components/ContractFiltersPanel';
import { ContractSearchFormDialog, type ContractSearchFormTarget } from '../components/ContractSearchFormDialog';
import { FilterChips, QuickFilterChips } from '../components/FilterChips';
import { DetailDrawer } from '../components/DetailDrawer';
import { ListView } from '../components/ListView';
import { MySearches } from '../components/MySearches';
import { PageHeader } from '../components/PageHeader';
import { Tabs } from '../components/Tabs';
import { ContractFavoriteButton } from '../components/FavoriteButton';
import { formatMoneyValue } from '../utils/money';
import { sentenceText } from '../utils/sentenceText';
import { addDaysToIsoDate } from '../utils/dates';
import { ContractsUpdating, LoadError, LoadingBlock } from '../components/LoadStates';
import { SearchCoverageDetails } from '../components/SearchCoverageDetails';
import { VirtualCardList } from '../components/VirtualCardList';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useInfiniteList } from '../hooks/useInfiniteList';
import { fetchContracts } from '../services/contractsService';
import { fetchContractSavedSearches } from '../services/contractSearchesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { isContractStoreUpdating } from '../services/tendersApiError';
import { CONTRACT_SORTS, type ContractListItem, type ContractSearchResult } from '../types';
import {
  CONTRACT_URL_PARAM,
  clearAllContractFilters,
  contractFilterChips,
  EXPIRY_SHORTCUT_DAYS,
  expiryWithinDays,
  parseContractSearchParams,
  toContractApiQuery,
  toContractSearchParams,
  withContractFilters,
  type ContractSearchState,
} from '../utils/contractFilters';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { contractKeyFromParam } from '../utils/contractKey';
import { contractStateToForm } from '../utils/contractSearchForm';
import { LIST_PAGE_SIZE, withPaging } from '../utils/infiniteList';
import { CONTRACT_SORT_LABELS, TERMS_MODE_LABELS } from '../utils/labels';

// Contratos a vencer (plano .plans/licitacoes-contratos-a-vencer.md, Parte B):
// os contratos vigentes do PNCP, com filtros na URL, chips, cards com rolagem
// infinita, "Salvar esta busca" e o contrato no painel lateral (?contrato=).

/** Identifica o contrato na lista. */
const contractListKey = (contract: ContractListItem) => contract.pncpControlNumber;

/** Estado da navegação que abriu o painel do contrato pela lista. */
interface ContractDrawerNavigation {
  contractDrawer?: boolean;
}
const CONTRACT_DRAWER_STATE: ContractDrawerNavigation = { contractDrawer: true };

export function ContractsScreen({ supplierCnpj }: { supplierCnpj?: string } = {}) {
  const [params, setParams] = useSearchParams();
  const sphere = useOutletContext<CatalogSphere>();
  const location = useLocation();
  const navigate = useNavigate();
  const paramsText = params.toString();
  const state = useMemo(() => {
    const parsed = parseContractSearchParams(new URLSearchParams(paramsText));
    return { ...parsed, spheres: [], supplierCnpjs: supplierCnpj ? [supplierCnpj] : parsed.supplierCnpjs };
  }, [paramsText, supplierCnpj]);
  const todayIso = getLocalTodayIso();
  const useSavedTerms = state.savedSearchId === null && !state.q && !state.favoritesOnly &&
    !state.supplierCnpjs.length && !state.agencyCnpjs.length && !state.number;
  const apiQuery = useMemo(() => {
    const query = new URLSearchParams(queryWithCatalogSphere(toContractApiQuery(state), sphere));
    if (useSavedTerms) query.set('savedTerms', 'true');
    if (!state.contractTypes.length && !state.favoritesOnly) query.set('excludeCommitments', 'true');
    if (state.includeClosed) {
      const yesterday = addDaysToIsoDate(todayIso, -1);
      query.set('expiryTo', state.expiryTo && state.expiryTo < yesterday ? state.expiryTo : yesterday);
    } else if (state.favoritesOnly) {
      query.set('expiryFrom', state.expiryFrom && state.expiryFrom > todayIso ? state.expiryFrom : todayIso);
    }
    return query.toString();
  }, [state, sphere, todayIso, useSavedTerms]);
  const contractKey = contractKeyFromParam(params.get(CONTRACT_URL_PARAM));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<ContractSearchFormTarget | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [text, setText] = useState(state.q);

  // Busca trocada de fora (chip, voltar): o campo acompanha.
  useEffect(() => setText(state.q), [state.q]);

  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const savedSearches = useQuery({
    queryKey: tendersQueryKeys.contractSavedSearches,
    queryFn: fetchContractSavedSearches,
  });
  const missingTerms = useSavedTerms && savedSearches.isSuccess &&
    !savedSearches.data.some((search) => search.terms.some((term) => term.trim()));
  const results = useInfiniteList<ContractListItem, ContractSearchResult>({
    queryKey: tendersQueryKeys.contractInfiniteList(apiQuery),
    enabled: !useSavedTerms || (savedSearches.isSuccess && !missingTerms),
    fetchPage: (page) => fetchContracts(withPaging(apiQuery, { page, perPage: LIST_PAGE_SIZE })),
    getKey: contractListKey,
    retryWhileStoreUpdating: true,
  });
  const countQuery = new URLSearchParams(apiQuery);
  countQuery.delete('expiryTo');
  countQuery.delete('expiryFrom');
  countQuery.delete('sort');
  countQuery.set('expiryCountsOnly', 'true');
  const counts = useQuery({
    queryKey: tendersQueryKeys.contractSearch(countQuery.toString()),
    queryFn: () => fetchContracts(countQuery.toString()),
    enabled: !state.includeClosed && !!results.firstPage,
    staleTime: 2 * 60_000,
  });
  const applyState = useCallback((next: ContractSearchState) => {
    const nextParams = toContractSearchParams(next);
    nextParams.set('sphere', sphere);
    if (supplierCnpj) nextParams.set('aba', 'contratos');
    setParams(nextParams);
  }, [setParams, sphere, supplierCnpj]);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const closeForm = useCallback(() => setFormTarget(null), []);
  const closeContract = useCallback(() => {
    if ((location.state as ContractDrawerNavigation | null)?.contractDrawer) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete(CONTRACT_URL_PARAM);
    setParams(next, { replace: true });
  }, [location.state, navigate, params, setParams]);

  const chips = contractFilterChips(state, {
    ...lookups,
    savedSearchName: (id) => savedSearches.data?.find((search) => search.id === id)?.name,
  });
  const inSavedSearch = state.savedSearchId !== null;
  const firstPage = results.firstPage;
  const total = results.total;
  const sortOptions = CONTRACT_SORTS.filter((sort) => sort !== 'relevance' || state.q.trim() !== '');
  const totalLabel = firstPage ? `${total.toLocaleString('pt-BR')} ${total === 1 ? 'contrato' : 'contratos'}` : undefined;

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const cnpj = cnpjFromSearchText(text);
    if (cnpj) {
      navigate(cnpjPagePath(cnpj));
      return;
    }
    applyState(withContractFilters(state, { q: text.trim(), savedSearchId: null }));
  };

  const detailLinkFor = (key: string) => {
    const next = new URLSearchParams(params);
    next.set(CONTRACT_URL_PARAM, key);
    return { search: `?${next.toString()}` };
  };

  const openSaveForm = () => {
    const { values, leftOut } = contractStateToForm(state, firstPage?.parsedQuery ?? { terms: [], termsMode: state.termsMode, excludedTerms: [] });
    setFormTarget({ initialValues: values, leftOut });
  };

  const filtersPanel = (
    <ContractFiltersPanel
      state={state}
      onChange={applyState}
      domains={{
        data: domains.data,
        errorMessage: domains.isError ? domains.error.message : null,
        retry: () => void domains.refetch(),
        retrying: domains.isFetching,
      }}
      lookups={lookups}
      todayIso={todayIso}
    />
  );

  let content;
  if (useSavedTerms && savedSearches.isError) {
    content = <LoadError message={savedSearches.error.message} onRetry={() => void savedSearches.refetch()} />;
  } else if (missingTerms) {
    content = <EmptyState icon={SearchX} title="Crie sua primeira busca"
      description="Salve palavras-chave para ver contratos relacionados ao seu trabalho."
      action={<Button type="button" size="sm" onClick={openSaveForm}>Criar busca</Button>} />;
  } else if (results.isPending || (results.isFetching && !firstPage)) {
    content = <LoadingBlock label="Buscando contratos…" />;
  } else if (isContractStoreUpdating(results.error)) {
    content = <ContractsUpdating message={results.error?.message} onRetry={results.reload} retrying={results.isFetching} />;
  } else if (results.error || !firstPage) {
    content = (
      <LoadError
        title="Não foi possível buscar os contratos"
        message={results.error?.message ?? 'Tente de novo em instantes.'}
        onRetry={results.reload}
        retrying={results.isFetching}
      />
    );
  } else if (total === 0) {
    content = (
      <EmptyState
        icon={SearchX}
        title="Nenhum resultado no acervo para este recorte."
        action={(
          <>
            {chips.length > 0 && (
              <Button type="button" variant="secondary" size="sm" onClick={() => applyState(clearAllContractFilters(state))}>
                Limpar filtros
              </Button>
            )}
            <SearchCoverageDetails dataset="contracts" scope={sphere} municipalityCodes={state.municipalityCodes} year={state.contractYear} />
          </>
        )}
      />
    );
  } else {
    content = (
      <div className={`flex flex-col gap-4 transition-opacity ${results.isPlaceholderData ? 'opacity-60' : ''}`}>
        {results.isPlaceholderData && state.includeClosed && (
          <p role="status" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 size={14} className="animate-spin text-brand-600 dark:text-brand-400" aria-hidden="true" />
            Buscando em todos os contratos…
          </p>
        )}
        <ListView screen={supplierCnpj ? 'concorrente-contratos' : 'contratos'} label="Contratos" items={results.items} getKey={contractListKey}
          columns={[
            { key: 'object', label: 'Objeto', render: (contract) => <Link to={detailLinkFor(contract.pncpControlNumber)} state={CONTRACT_DRAWER_STATE} className="line-clamp-2 font-semibold hover:underline">{sentenceText(contract.contractObject)}</Link> },
            { key: 'agency', label: 'Órgão / UF', render: (contract) => [contract.agencyName, contract.state].filter(Boolean).join(' · ') },
            { key: 'expiry', label: 'Vencimento', render: (contract) => contract.expiresOn?.split('-').reverse().join('/') ?? '—', onSort: () => applyState(withContractFilters(state, { sort: 'expiryAsc' })), sort: state.sort === 'expiryAsc' ? 'ascending' : undefined },
            { key: 'value', label: 'Valor', render: (contract) => formatMoneyValue(contract.globalValue), onSort: () => applyState(withContractFilters(state, { sort: state.sort === 'valueDesc' ? 'valueAsc' : 'valueDesc' })), sort: state.sort === 'valueDesc' ? 'descending' : state.sort === 'valueAsc' ? 'ascending' : undefined },
            { key: 'track', label: 'Monitorar', render: (contract) => <ContractFavoriteButton contract={contract} /> },
          ]}
          more={results.hasNextPage ? results.loadMore : undefined} busy={results.isFetchingNextPage}
          cards={<VirtualCardList
          items={results.items}
          getKey={contractListKey}
          renderItem={(contract) => (
            <ContractCard
              contract={contract}
              todayIso={todayIso}
              detailLink={detailLinkFor(contract.pncpControlNumber)}
              detailLinkState={CONTRACT_DRAWER_STATE}
            />
          )}
          total={total}
          hasNextPage={results.hasNextPage}
          isFetchingNextPage={results.isFetchingNextPage}
          onLoadMore={results.loadMore}
          nextPageError={results.nextPageError}
          resetKey={apiQuery}
          label="Contratos"
          />}
        />
      </div>
    );
  }

  return (
    <section className="flex flex-col">
      {!supplierCnpj && <PageHeader title="Contratos" subtitle="Consulte vigências e monitore os contratos de interesse." />}
      <div className="mb-3">
        <Tabs tabs={[{ id: "active", label: "Vigentes" }, { id: "history", label: "Histórico" }]}
          active={state.includeClosed ? "history" : "active"} idPrefix="contract-period" label="Vigência dos contratos"
          onChange={(value) => applyState(withContractFilters(state, { includeClosed: value === "history", expiryFrom: null, expiryTo: null }))} />
      </div>
      <form role="search" onSubmit={submitSearch} className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Buscar contratos por palavras-chave ou abrir um CNPJ</span>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="tenders-local-search"
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Ex.: limpeza "coleta de lixo" -hospitalar'
            className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-3 text-[15px] text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-[rgba(8,145,178,0.12)] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </label>
        <Button type="submit" className="h-12">
          Buscar
        </Button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {!inSavedSearch && (
          <ToggleGroup
            value={state.termsMode}
            onChange={(value) => applyState(withContractFilters(state, { termsMode: value === 'OU' ? 'OU' : 'E' }))}
            options={[
              { value: 'E', label: TERMS_MODE_LABELS.E },
              { value: 'OU', label: TERMS_MODE_LABELS.OU },
            ]}
          />
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Aspas para frase exata e hífen para excluir: <span className="whitespace-nowrap font-mono">"coleta de lixo" -hospitalar</span>. Um CNPJ abre a página dele.
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setFiltersOpen(true)}
          icon={<SlidersHorizontal size={15} aria-hidden="true" />}
          className="ml-auto lg:hidden"
        >
          Filtros{chips.length > 0 ? ` (${chips.length})` : ''}
        </Button>
      </div>

      {savedName && (
        <div
          role="status"
          className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <CircleCheck size={14} className="shrink-0" aria-hidden="true" />
          <span>
            Busca “{savedName}” salva.{' '}
            <Link to="/buscas?aba=contratos" className="font-semibold underline underline-offset-2">
              Ver buscas salvas
            </Link>
          </span>
          <button type="button" onClick={() => setSavedName(null)} aria-label="Fechar aviso" className="ml-auto rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-500/20">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-1 items-start gap-6">
        <aside
          aria-label="Filtros"
          className="hidden w-64 shrink-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 lg:block"
        >
          {filtersPanel}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-3 self-stretch">
          {!supplierCnpj && <MySearches items={(savedSearches.data ?? []).map((item) => ({ ...item, count: item.activeCount ?? 0 }))}
            active={state.savedSearchId} onSelect={(id) => applyState(withContractFilters(state, { savedSearchId: id }))}
            onSave={openSaveForm} managePath="/buscas?aba=contratos" disabled={inSavedSearch || results.isPlaceholderData}
            loading={savedSearches.isPending} error={savedSearches.error?.message} />}
          {!state.includeClosed && <QuickFilterChips label="Prazo de vencimento"
            choices={EXPIRY_SHORTCUT_DAYS.map((days) => {
              const range = expiryWithinDays(days, todayIso);
              return { id: days, label: `${days} dias`, count: counts.data?.expiryCounts?.find((item) => item.days === days)?.count,
                active: state.expiryFrom === range.expiryFrom && state.expiryTo === range.expiryTo };
            })}
            onChange={(days) => {
              const range = expiryWithinDays(days, todayIso);
              applyState(withContractFilters(state, range.expiryFrom === state.expiryFrom && range.expiryTo === state.expiryTo
                ? { expiryFrom: null, expiryTo: null } : range));
            }} />}
          <FilterChips chips={chips.filter(({ key }) => key !== 'includeClosed').map((chip) =>
            chip.key === 'favoritesOnly' ? { ...chip, label: 'Monitorados' } : chip)}
            onRemove={applyState} onClearAll={() => applyState(clearAllContractFilters(state))} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
              {totalLabel ?? 'Contratos'}
              {results.isFetching && !results.isPending && <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                Ordenar
                <Select
                  value={state.sort}
                  onChange={(event) => {
                    const sort = CONTRACT_SORTS.find((option) => option === event.target.value);
                    if (sort) applyState(withContractFilters(state, { sort }));
                  }}
                  className="w-[200px]"
                >
                  {sortOptions.map((sort) => (
                    <option key={sort} value={sort}>
                      {CONTRACT_SORT_LABELS[sort]}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          </div>

          {content}


        </div>
      </div>

      <Drawer
        open={filtersOpen}
        title="Filtros"
        subtitle={totalLabel}
        onClose={closeFilters}
        size="sm"
        footer={
          <Button type="button" className="w-full" onClick={closeFilters}>
            Ver os contratos
          </Button>
        }
      >
        {filtersPanel}
      </Drawer>

      <DetailDrawer id={contractKey} ids={results.items.map(contractListKey)} title="Detalhe do contrato" onClose={closeContract}
        onStep={(key) => navigate(detailLinkFor(key), { replace: true, state: location.state })} pageFor={(key) => `/contratos/${encodeURIComponent(key)}`}>
        {contractKey !== null && <ContractDetailView key={contractKey} contractKey={contractKey} inDrawer />}
      </DetailDrawer>

      <ContractSearchFormDialog target={formTarget} onClose={closeForm} onSaved={(saved) => setSavedName(saved.name)} />
    </section>
  );
}
