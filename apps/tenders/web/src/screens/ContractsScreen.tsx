import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, SearchX, SlidersHorizontal } from 'lucide-react';
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { ResponsiveSearchFilters } from '../components/ResponsiveSearchFilters';
import { EmptyState } from '@ui/components/EmptyState';
import { ContractCardList } from '../components/ContractCardList';
import { DocumentationFilesTab } from '../components/DocumentationFilesTab';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { ContractFiltersPanel } from '../components/ContractFiltersPanel';
import { FilterChips, QuickFilterChips } from '../components/FilterChips';
import { DetailDrawer } from '../components/DetailDrawer';
import { ListScrollArea, ListView } from '../components/ListView';
import { ListPagination } from '../components/ListPagination';
import { PageHeader } from '../components/PageHeader';
import { TenderSearchForm } from '../components/TenderSearchForm';
import { ContractFavoriteButton } from '../components/FavoriteButton';
import { formatMoneyValue } from '../utils/money';
import { sentenceText } from '../utils/sentenceText';
import { getBrasiliaTodayIso } from '../utils/dates';
import { ContractsUpdating, LoadError, LoadingBlock, RetainedListNotice, useFirstContentMark } from '../components/LoadStates';
import { SearchCoverageDetails } from '../components/SearchCoverageDetails';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useSearchListPage } from '../hooks/useSearchListPage';
import { useSearchFilterDraft } from '../hooks/useSearchFilterDraft';
import { fetchContracts } from '../services/contractsService';
import { fetchContractSavedSearches } from '../services/contractSearchesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { isContractStoreUpdating, isPncpLiveUnavailable } from '../services/tendersApiError';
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
  withContractFilters,
  type ContractSearchState,
} from '../utils/contractFilters';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { useTenderAccountKey } from '../hooks/useTenderAccess';
import { hasSearchText, readQuotedKeywords } from '../utils/searchKeywords';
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
  const account = useTenderAccountKey();
  const paramsText = params.toString();
  const state = useMemo(() => {
    const parsed = parseContractSearchParams(new URLSearchParams(paramsText));
    return { ...parsed, spheres: [], supplierCnpjs: supplierCnpj ? [supplierCnpj] : parsed.supplierCnpjs };
  }, [paramsText, supplierCnpj]);
  const { filters, editFilters, resetFilters } = useSearchFilterDraft<ContractSearchState>(state);
  const legacyKeywords = supplierCnpj && state.terms.length === 0 ? readQuotedKeywords(state.q, state.termsMode) : undefined;
  const todayIso = getBrasiliaTodayIso();
  const dates = contractVigencyDates(state, todayIso);
  const apiQuery = queryWithCatalogSphere(toContractApiQuery({ ...state, ...dates }), sphere);
  const searchQuery = new URLSearchParams(apiQuery);
  const source = params.get('fonte');
  const canUseLive = !supplierCnpj && state.savedSearchId === null && !state.favoritesOnly;
  const tryOfficial = canUseLive && source !== 'acervo' && (source !== null || toContractSearchParams(state).size > 0);
  if (tryOfficial) searchQuery.set('source', 'auto');
  if (!state.contractTypes.length && !state.favoritesOnly) searchQuery.set('excludeCommitments', 'true');
  const contractKey = contractKeyFromParam(params.get(CONTRACT_URL_PARAM));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const resultsHeader = useRef<HTMLDivElement>(null);

  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const savedSearches = useQuery({
    queryKey: tendersQueryKeys.contractSavedSearches,
    queryFn: fetchContractSavedSearches,
    enabled: state.savedSearchId !== null,
  });
  const { result: results, data, showingLastResult, page, perPage, hasNext, waitingForPage, changePaging } = useSearchListPage(
    searchQuery.toString(), tendersQueryKeys.contractList, fetchContracts, dates !== null,
  );
  useFirstContentMark(results.isSuccess && !results.isPlaceholderData && dates !== null);
  const applyState = useCallback((next: ContractSearchState, selectedSource = source) => {
    const nextParams = toContractSearchParams(next);
    nextParams.set('sphere', sphere);
    if (selectedSource && !supplierCnpj) nextParams.set('fonte', selectedSource);
    setListPaging(nextParams, { page: 1, perPage });
    if (supplierCnpj) nextParams.set('aba', 'contratos');
    setParams(nextParams);
  }, [setParams, source, sphere, supplierCnpj, perPage]);
  const officialRequirements = data?.officialRequirements ?? [];
  const sourceButton = tryOfficial && (data?.partial || isPncpLiveUnavailable(results.error)) && <Button type="button" variant="secondary"
    size="sm" onClick={() => applyState(state, 'acervo')}>Buscar no acervo</Button>;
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

  const appliedChips = contractFilterChips(supplierCnpj ? { ...state, supplierCnpjs: [] } : state, {
    ...lookups,
    savedSearchName: (id) => savedSearches.data?.find((search) => search.id === id)?.name,
  });
  const chips = appliedChips.filter(({ key }) => key !== 'number' && (key !== 'q' || state.terms.length === 0));
  const canClear = appliedChips.length > 0;
  const items = data?.items ?? [];
  const sortOptions = CONTRACT_SORTS.filter((sort) => sort !== 'relevance' || hasSearchText(state));
  const resultKey = `${searchQuery}:${page}:${perPage}`;

  const detailLinkFor = (key: string) => {
    const next = new URLSearchParams(params);
    next.set(CONTRACT_URL_PARAM, key);
    return { search: `?${next.toString()}` };
  };

  const filtersPanel = (
    <ContractFiltersPanel
      state={filters}
      supplierLocked={Boolean(supplierCnpj)}
      onChange={editFilters}
      officialRequirements={officialRequirements}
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
  if (dates !== null && results.isPending) {
    content = <LoadingBlock label="Buscando contratos…" />;
  } else if (dates !== null && !data && isContractStoreUpdating(results.error)) {
    content = <ContractsUpdating message={results.error?.message} onRetry={() => void results.refetch()} retrying={results.isFetching} />;
  } else if (dates !== null && !data) {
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
        title={page > 1 ? 'Esta página está vazia.' : data?.source === 'pncp'
          ? data.partial ? 'A consulta parcial não encontrou resultados.' : 'Nenhum resultado na fonte oficial para este recorte.'
          : 'Nenhum resultado no acervo para este recorte.'}
        action={(
          <>
            {page > 1 && <Button type="button" variant="secondary" size="sm" onClick={() => changePaging({ page: 1, perPage })}>Primeira página</Button>}
            {canClear && (
              <Button type="button" variant="secondary" size="sm" onClick={() => applyState(clearAllContractFilters(state))}>
                Limpar filtros
              </Button>
            )}
            {data?.source !== 'pncp' && <SearchCoverageDetails dataset="contracts" scope={sphere}
              municipalityCodes={state.municipalityCodes} year={state.contractYear} />}
          </>
        )}
      />
    );
  } else {
    const cards = <ContractCardList items={items} todayIso={todayIso} detailLinkFor={detailLinkFor}
      detailLinkState={CONTRACT_DRAWER_STATE} />;
    content = supplierCnpj ? (
      <ListView screen="concorrente-contratos" label="Contratos" items={items} getKey={contractListKey} scrollRows resetKey={resultKey}
        rowAction={{ label: (contract) => sentenceText(contract.contractObject), run: (contract) => navigate(detailLinkFor(contract.pncpControlNumber), { state: CONTRACT_DRAWER_STATE }) }}
        columns={[
          { key: 'object', label: 'Objeto', render: (contract) => <span className="line-clamp-2">{sentenceText(contract.contractObject)}</span> },
          { key: 'agency', label: 'Órgão / UF', render: (contract) => [contract.agencyName, contract.state].filter(Boolean).join(' · ') },
          { key: 'expiry', label: 'Vencimento', render: (contract) => contract.expiresOn?.split('-').reverse().join('/') ?? '—', onSort: () => applyState(withContractFilters(state, { sort: 'expiryAsc' })), sort: state.sort === 'expiryAsc' ? 'ascending' : undefined },
          { key: 'value', label: 'Valor', render: (contract) => formatMoneyValue(contract.globalValue), onSort: () => applyState(withContractFilters(state, { sort: state.sort === 'valueDesc' ? 'valueAsc' : 'valueDesc' })), sort: state.sort === 'valueDesc' ? 'descending' : state.sort === 'valueAsc' ? 'ascending' : undefined },
          { key: 'track', label: 'Monitorar', render: (contract) => <ContractFavoriteButton contract={contract} /> },
        ]}
        cards={cards}
      />
    ) : cards;
  }

  const pagination = (
    <ListPagination page={page} perPage={perPage} hasNext={hasNext} pending={dates !== null && (results.isPending || waitingForPage)}
      onChange={(paging) => {
        if (!supplierCnpj) resultsHeader.current?.focus({ preventScroll: true });
        changePaging(paging);
      }} />
  );

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0">
        {!supplierCnpj && <PageHeader title="Contratos" subtitle="Consulte vigências e monitore os contratos de interesse."
          action={<Button type="button" variant="secondary" onClick={() => setEvidenceOpen(true)}>Contratos próprios e atestados</Button>} />}
        <TenderSearchForm
          key={JSON.stringify([account, supplierCnpj, state.q, state.terms, state.termsMode, state.number, state.savedSearchId])}
          label="Buscar contratos por objeto, número, processo ou número de controle"
          order={{
            value: sortOptions.includes(state.sort) ? state.sort : defaultContractSort(state.vigency),
            options: sortOptions.map((value) => ({ value, label: CONTRACT_SORT_LABELS[value] })),
            onChange: (sort) => applyState({ ...state, sort }),
          }}
          applied={legacyKeywords ? { q: '', terms: legacyKeywords, termsMode: state.termsMode } : state}
          appliedNumber={state.number}
          onSearch={(search, number) => {
            const next = withContractFilters(filters, { ...search, number, savedSearchId: null });
            if ((next.publishedFrom && next.publishedTo && next.publishedFrom > next.publishedTo) ||
                contractVigencyDates(next, todayIso) === null) return false;
            resetFilters();
            closeFilters();
            if ((source === 'auto' || supplierCnpj) && page === 1 &&
                toContractSearchParams(next).toString() === toContractSearchParams(state).toString()) {
              void results.refetch();
            } else {
              applyState(next, 'auto');
            }
          }}
        />

        <div className="mt-2 flex justify-end lg:hidden">
          <Button type="button" variant="secondary" size="sm" onClick={() => setFiltersOpen(true)}
            icon={<SlidersHorizontal size={15} aria-hidden="true" />}>
            Filtros{chips.length > 0 ? ` (${chips.length})` : ''}
          </Button>
        </div>
      </div>

      <div className="mt-3 flex min-h-0 flex-1 items-start gap-4">
        <ResponsiveSearchFilters open={filtersOpen} onClose={closeFilters}>
          {filtersPanel}
        </ResponsiveSearchFilters>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 self-stretch">
          {(filters.vigency === 'vigentes' || canClear) && <div className="scrollbar-thin grid max-h-28 shrink-0 gap-2 overflow-y-auto">
            {filters.vigency === 'vigentes' && <QuickFilterChips label="Prazo de vencimento"
              choices={EXPIRY_SHORTCUT_DAYS.map((days) => {
                const range = expiryWithinDays(days, todayIso);
                return { id: days, label: `${days} dias`, active: filters.expiryFrom === range.expiryFrom && filters.expiryTo === range.expiryTo };
              })}
              onChange={(days) => {
                const range = expiryWithinDays(days, todayIso);
                editFilters(withContractFilters(filters, range.expiryFrom === filters.expiryFrom && range.expiryTo === filters.expiryTo
                  ? { expiryFrom: null, expiryTo: null } : range));
              }} />}
            <FilterChips chips={chips.map((chip) =>
              chip.key === 'favoritesOnly' ? { ...chip, label: 'Monitorados' } : chip)}
              canClear={canClear} onRemove={applyState} onClearAll={() => {
                resetFilters();
                applyState(clearAllContractFilters(state), null);
              }} />
          </div>}

          <div ref={resultsHeader} tabIndex={supplierCnpj ? undefined : -1}
            className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
              {data?.source === 'pncp' ? 'Contratos da fonte oficial' : data && (officialRequirements.length > 0 || source === 'acervo') ? 'Contratos do acervo' : 'Contratos'}
              {results.isFetching && !results.isPending && <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />}
            </p>
            {sourceButton}
          </div>

          {data?.partial && <p className="text-sm text-slate-600 dark:text-slate-300">
            Consulta parcial à fonte oficial. Um período menor pode ajudar a consultar todos os registros do recorte.
          </p>}
          {data?.termDates === 'original' && items.length > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">
            A lista usa a vigência original. Consulte os aditivos no detalhe do contrato.
          </p>}
          {showingLastResult && <RetainedListNotice
            message={isContractStoreUpdating(results.error)
              ? 'O acervo está sendo preparado. Exibindo a última consulta.'
              : 'Exibindo a última consulta. A atualização falhou.'}
            onRetry={() => void results.refetch()} retrying={results.isFetching} />}
          {supplierCnpj && <div className="shrink-0">{pagination}</div>}
          {supplierCnpj && items.length > 0 ? content : <ListScrollArea label="Contratos" resetKey={resultKey}>{content}</ListScrollArea>}
          {!supplierCnpj && <div className="shrink-0">{pagination}</div>}
        </div>
      </div>

      <DetailDrawer id={contractKey} ids={items.map(contractListKey)} title="Detalhe do contrato" onClose={closeContract}
        onStep={(key) => navigate(detailLinkFor(key), { replace: true, state: location.state })} pageFor={(key) => `/contratos/${encodeURIComponent(key)}`}>
        {contractKey !== null && (
          <ScreenBoundary key={contractKey}>
            <Suspense fallback={<LoadingBlock label="Carregando detalhes do contrato…" layout="detail" />}>
              <ContractDetailView contractKey={contractKey} live={data?.source === 'pncp'} />
            </Suspense>
          </ScreenBoundary>
        )}
      </DetailDrawer>
      {evidenceOpen && <Dialog portal open title="Contratos próprios e atestados" size="xl" fullHeight scrollBody={false}
        onClose={() => setEvidenceOpen(false)}>
        <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5"><DocumentationFilesTab section="contracts" /></div>
      </Dialog>}
    </section>
  );
}
