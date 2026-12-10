import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, SearchX, SlidersHorizontal } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { ResponsiveSearchFilters } from '../components/ResponsiveSearchFilters';
import { EmptyState } from '@ui/components/EmptyState';
import { InfoBanner } from '@ui/components/InfoBanner';
import { Select } from '@ui/components/form';
import { ContractCard } from '../components/ContractCard';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { ContractFiltersPanel } from '../components/ContractFiltersPanel';
import { FilterChips, QuickFilterChips } from '../components/FilterChips';
import { DetailDrawer } from '../components/DetailDrawer';
import { ListView } from '../components/ListView';
import { ListPagination } from '../components/ListPagination';
import { PageHeader } from '../components/PageHeader';
import { TenderSearchForm } from '../components/TenderSearchForm';
import { ContractFavoriteButton } from '../components/FavoriteButton';
import { formatMoneyValue } from '../utils/money';
import { sentenceText } from '../utils/sentenceText';
import { getBrasiliaTodayIso } from '../utils/dates';
import { ContractsUpdating, LoadError, LoadingBlock, useFirstContentMark } from '../components/LoadStates';
import { SearchCoverageDetails } from '../components/SearchCoverageDetails';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useSearchListPage } from '../hooks/useSearchListPage';
import { fetchContracts } from '../services/contractsService';
import { fetchContractSavedSearches } from '../services/contractSearchesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { isContractStoreUpdating, isTransientTenderReadError } from '../services/tendersApiError';
import { CONTRACT_SORTS, type ContractListItem } from '../types';
import {
  CONTRACT_URL_PARAM,
  clearAllContractFilters,
  defaultContractSort,
  contractFilterChips,
  contractVigencyDates,
  EXPIRY_SHORTCUT_DAYS,
  expiryWithinDays,
  parseContractSearchParams,
  toContractApiQuery,
  toContractSearchParams,
  usesContractInterests,
  withContractFilters,
  type ContractSearchState,
} from '../utils/contractFilters';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { selectedTenderAccount } from '../services/session';
import { readContextSearchKeywords, SEARCH_SCOPE_PARAM, withSearchInterests } from '../utils/searchKeywords';
import { contractKeyFromParam } from '../utils/contractKey';
import { setListPaging } from '../utils/listPaging';
import { CONTRACT_SORT_LABELS } from '../utils/labels';

const ContractDetailView = lazy(() => import('../components/ContractDetailView').then(({ ContractDetailView }) => ({ default: ContractDetailView })));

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
  const account = selectedTenderAccount();
  const useInterests = usesContractInterests(params, supplierCnpj);
  const paramsText = params.toString();
  const state = useMemo(() => {
    const parsed = parseContractSearchParams(new URLSearchParams(paramsText), supplierCnpj);
    return { ...parsed, spheres: [], supplierCnpjs: supplierCnpj ? [supplierCnpj] : parsed.supplierCnpjs };
  }, [paramsText, supplierCnpj]);
  const contextKeywords = useMemo(() => supplierCnpj ? readContextSearchKeywords(state.q, state.termsMode) : undefined,
    [supplierCnpj, state.q, state.termsMode]);
  const todayIso = getBrasiliaTodayIso();
  const dates = contractVigencyDates(state, todayIso);
  const apiQuery = queryWithCatalogSphere(toContractApiQuery({ ...state, ...dates }), sphere);
  const searchQuery = new URLSearchParams(useInterests ? withSearchInterests(apiQuery) : apiQuery);
  if (!state.contractTypes.length && !state.favoritesOnly) searchQuery.set('excludeCommitments', 'true');
  const contractKey = contractKeyFromParam(params.get(CONTRACT_URL_PARAM));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const resultsHeader = useRef<HTMLDivElement>(null);

  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const savedSearches = useQuery({
    queryKey: tendersQueryKeys.contractSavedSearches,
    queryFn: fetchContractSavedSearches,
    enabled: state.savedSearchId !== null,
  });
  const { result: results, interests, page, perPage, total, lastPage, hasNext, changePaging } = useSearchListPage(
    searchQuery.toString(), tendersQueryKeys.contractList, fetchContracts, dates !== null,
  );
  useFirstContentMark(results.isSuccess && !results.isPlaceholderData && dates !== null);
  const countQuery = new URLSearchParams(searchQuery);
  countQuery.delete('expiryTo');
  countQuery.delete('expiryFrom');
  countQuery.delete('sort');
  countQuery.set('expiryCountsOnly', 'true');
  const counts = useQuery({
    queryKey: [...tendersQueryKeys.contractSearch(countQuery.toString()), account, 'expiry-counts', results.data?.interests?.updatedAt],
    queryFn: ({ signal }) => fetchContracts(countQuery.toString(), signal),
    enabled: state.vigency === 'vigentes' && results.isSuccess && !results.isPlaceholderData && dates !== null,
    staleTime: 2 * 60_000,
  });
  const applyState = useCallback((next: ContractSearchState, personal = useInterests) => {
    const nextParams = toContractSearchParams(next);
    nextParams.set('sphere', sphere);
    setListPaging(nextParams, { page: 1, perPage });
    if (supplierCnpj) nextParams.set('aba', 'contratos');
    else nextParams.set(SEARCH_SCOPE_PARAM, personal ? 'ramo' : 'todos');
    setParams(nextParams);
  }, [setParams, sphere, supplierCnpj, perPage, useInterests]);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const closeContract = useCallback(() => {
    if ((location.state as ContractDrawerNavigation | null)?.contractDrawer) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete(CONTRACT_URL_PARAM);
    setParams(next, { replace: true });
  }, [location.state, navigate, params, setParams]);

  const chips = contractFilterChips(supplierCnpj ? { ...state, supplierCnpjs: [] } : state, {
    ...lookups,
    savedSearchName: (id) => savedSearches.data?.find((search) => search.id === id)?.name,
  });
  const showingLastResult = dates !== null && results.data !== undefined && isTransientTenderReadError(results.error);
  const items = dates === null || (results.error && !showingLastResult) ? [] : results.data?.items ?? [];
  const sortOptions = CONTRACT_SORTS.filter((sort) => sort !== 'relevance' || state.q || interests?.terms.length);
  const totalLabel = dates === null ? '0 contratos' :
    total === undefined ? undefined : `${total.toLocaleString('pt-BR')} ${total === 1 ? 'contrato' : 'contratos'}`;

  const detailLinkFor = (key: string) => {
    const next = new URLSearchParams(params);
    next.set(CONTRACT_URL_PARAM, key);
    return { search: `?${next.toString()}` };
  };

  const filtersPanel = (
    <ContractFiltersPanel
      state={state}
      supplierLocked={Boolean(supplierCnpj)}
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

  const sortControl = (
    <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      Ordenar
      <Select
        value={sortOptions.includes(state.sort) ? state.sort : defaultContractSort(state.vigency)}
        onChange={(event) => {
          const sort = CONTRACT_SORTS.find((option) => option === event.target.value);
          if (sort) applyState({ ...state, sort });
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
  );

  let content;
  if (dates !== null && results.isPending) {
    content = <LoadingBlock label="Buscando contratos…" />;
  } else if (dates !== null && !showingLastResult && isContractStoreUpdating(results.error)) {
    content = <ContractsUpdating message={results.error?.message} onRetry={() => void results.refetch()} retrying={results.isFetching} />;
  } else if (dates !== null && !showingLastResult && (results.error || !results.data)) {
    content = (
      <LoadError
        title="Não foi possível buscar os contratos"
        message={results.error?.message ?? 'Tente de novo em instantes.'}
        onRetry={() => void results.refetch()}
        retrying={results.isFetching}
      />
    );
  } else if (items.length === 0) {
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
    const cards = (
      <ul className="grid gap-3">
        {items.map((contract) => (
          <li key={contractListKey(contract)}>
            <ContractCard contract={contract} todayIso={todayIso} detailLink={detailLinkFor(contract.pncpControlNumber)}
              detailLinkState={CONTRACT_DRAWER_STATE} />
          </li>
        ))}
      </ul>
    );
    content = supplierCnpj ? (
      <ListView screen="concorrente-contratos" label="Contratos" items={items} getKey={contractListKey}
        columns={[
          { key: 'object', label: 'Objeto', render: (contract) => <Link to={detailLinkFor(contract.pncpControlNumber)} state={CONTRACT_DRAWER_STATE} className="line-clamp-2 font-semibold hover:underline">{sentenceText(contract.contractObject)}</Link> },
          { key: 'agency', label: 'Órgão / UF', render: (contract) => [contract.agencyName, contract.state].filter(Boolean).join(' · ') },
          { key: 'expiry', label: 'Vencimento', render: (contract) => contract.expiresOn?.split('-').reverse().join('/') ?? '—', onSort: () => applyState(withContractFilters(state, { sort: 'expiryAsc' })), sort: state.sort === 'expiryAsc' ? 'ascending' : undefined },
          { key: 'value', label: 'Valor', render: (contract) => formatMoneyValue(contract.globalValue), onSort: () => applyState(withContractFilters(state, { sort: state.sort === 'valueDesc' ? 'valueAsc' : 'valueDesc' })), sort: state.sort === 'valueDesc' ? 'descending' : state.sort === 'valueAsc' ? 'ascending' : undefined },
          { key: 'track', label: 'Monitorar', render: (contract) => <ContractFavoriteButton contract={contract} /> },
        ]}
        toolbar={sortControl}
        cards={cards}
      />
    ) : cards;
  }

  const pagination = (
    <ListPagination page={page} perPage={perPage} lastPage={lastPage} hasNext={hasNext} pending={dates !== null && (results.isPending || results.isPlaceholderData)}
      onChange={(paging) => {
        if (!supplierCnpj) {
          resultsHeader.current?.focus({ preventScroll: true });
          resultsHeader.current?.scrollIntoView({ block: 'start' });
        }
        changePaging(paging);
      }} />
  );

  return (
    <section className="flex flex-col">
      {!supplierCnpj && <PageHeader title="Contratos" subtitle="Consulte vigências e monitore os contratos de interesse." />}
      <TenderSearchForm
        key={JSON.stringify([account, supplierCnpj, useInterests, state.q, state.termsMode, state.savedSearchId])}
        label="Buscar contratos por palavras-chave ou abrir um CNPJ"
        contextual={Boolean(supplierCnpj)}
        appliedTerms={useInterests ? interests?.terms : contextKeywords}
        appliedText={useInterests || contextKeywords ? undefined : state.q}
        appliedTermsMode={state.termsMode}
        onSearch={(q, termsMode, personal, hasInterests) => {
          const next = withContractFilters(state, { q, termsMode, savedSearchId: null });
          applyState(hasInterests ? { ...next, sort: state.sort } : next, personal);
        }}
      />

      <div className="mt-2 flex justify-end lg:hidden">
        <Button type="button" variant="secondary" size="sm" onClick={() => setFiltersOpen(true)}
          icon={<SlidersHorizontal size={15} aria-hidden="true" />}>
          Filtros{chips.length > 0 ? ` (${chips.length})` : ''}
        </Button>
      </div>

      <div className="mt-5 flex flex-1 items-start gap-6">
        <ResponsiveSearchFilters open={filtersOpen} onClose={closeFilters} subtitle={totalLabel} action="Ver os contratos">
          {filtersPanel}
        </ResponsiveSearchFilters>

        <div className="flex min-w-0 flex-1 flex-col gap-3 self-stretch">
          {state.vigency === 'vigentes' && <QuickFilterChips label="Prazo de vencimento"
            choices={EXPIRY_SHORTCUT_DAYS.map((days) => {
              const range = expiryWithinDays(days, todayIso);
              return { id: days, label: `${days} dias`, count: counts.data?.interests?.updatedAt === results.data?.interests?.updatedAt
                ? counts.data?.expiryCounts?.find((item) => item.days === days)?.count : undefined,
                active: state.expiryFrom === range.expiryFrom && state.expiryTo === range.expiryTo };
            })}
            onChange={(days) => {
              const range = expiryWithinDays(days, todayIso);
              applyState(withContractFilters(state, range.expiryFrom === state.expiryFrom && range.expiryTo === state.expiryTo
                ? { expiryFrom: null, expiryTo: null } : range));
            }} />}
          <FilterChips chips={chips.map((chip) =>
            chip.key === 'favoritesOnly' ? { ...chip, label: 'Monitorados' } : chip)}
            onRemove={applyState} onClearAll={() => applyState(clearAllContractFilters(state))} />

          <div ref={resultsHeader} tabIndex={supplierCnpj ? undefined : -1}
            className="flex scroll-mt-20 flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
              {totalLabel ?? 'Contratos'}
              {results.isFetching && !results.isPending && <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />}
            </p>
            {(!supplierCnpj || items.length === 0) && sortControl}
          </div>

          {showingLastResult && (
            <div role="status">
              <InfoBanner variant="warn">
                Não foi possível atualizar. Exibindo a última consulta.
                <Button type="button" size="sm" variant="secondary" disabled={results.isFetching} onClick={() => void results.refetch()}>
                  {results.isFetching ? 'Atualizando…' : 'Tentar de novo'}
                </Button>
              </InfoBanner>
            </div>
          )}
          {supplierCnpj && pagination}
          {content}
          {!supplierCnpj && pagination}
        </div>
      </div>

      <DetailDrawer id={contractKey} ids={items.map(contractListKey)} title="Detalhe do contrato" onClose={closeContract}
        onStep={(key) => navigate(detailLinkFor(key), { replace: true, state: location.state })} pageFor={(key) => `/contratos/${encodeURIComponent(key)}`}>
        {contractKey !== null && (
          <ScreenBoundary key={contractKey}>
            <Suspense fallback={<LoadingBlock label="Carregando detalhes do contrato…" layout="detail" />}>
              <ContractDetailView contractKey={contractKey} inDrawer />
            </Suspense>
          </ScreenBoundary>
        )}
      </DetailDrawer>
    </section>
  );
}
