import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, Clock, Loader2, SearchX, SlidersHorizontal } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { ResponsiveSearchFilters } from '../components/ResponsiveSearchFilters';
import { Drawer } from '@ui/components/drawer';
import { ListPagination } from '../components/ListPagination';
import { ListScrollArea } from '../components/ListView';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '@ui/components/EmptyState';
import { getLocalTodayIso } from '@ui/utils/date';
import { FilterChips } from '../components/FilterChips';
import { LoadError, LoadingBlock, RetainedListNotice, useFirstContentMark } from '../components/LoadStates';
import { NoticeCard } from '../components/NoticeCard';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { SearchCoverageDetails } from '../components/SearchCoverageDetails';
import { SearchFiltersPanel } from '../components/SearchFiltersPanel';
import { TenderSearchForm } from '../components/TenderSearchForm';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useSearchListPage } from '../hooks/useSearchListPage';
import { useSearchFilterDraft } from '../hooks/useSearchFilterDraft';
import { fetchInteractiveNotices, resolvePncpNotice } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { fetchSavedSearches } from '../services/savedSearchesService';
import { isPncpLiveUnavailable } from '../services/tendersApiError';
import { useTenderAccountKey } from '../hooks/useTenderAccess';
import { NOTICE_SORTS, type SearchNoticeItem } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { hasSearchText } from '../utils/searchKeywords';
import { noticeSearchToForm } from '../utils/savedSearchForm';
import { DEFAULT_CONTRACT_SEARCH_STATE, toContractSearchParams } from '../utils/contractFilters';
import { formatIsoDate } from '../utils/dates';
import { setListPaging } from '../utils/listPaging';
import { NOTICE_SORT_LABELS } from '../utils/labels';
import {
  MIN_DAYS_TO_CLOSE,
  NOTICE_URL_PARAM,
  clearAllFilters,
  filterChips,
  minimumClosingDate,
  parseSearchParams,
  toApiQuery,
  toSearchParams,
  withFilters,
  withMinimumDeadline,
  type SearchState,
} from '../utils/searchFilters';

const NoticeDetailView = lazy(() => import('../components/NoticeDetailView').then(({ NoticeDetailView }) => ({ default: NoticeDetailView })));

const SavedSearchFormDialog = lazy(() =>
  import('../components/SavedSearchFormDialog').then(({ SavedSearchFormDialog }) => ({ default: SavedSearchFormDialog })),
);

const PNCP_NOTICE_PARAM = 'editalPncp';

/** Estado da navegação que abriu o painel do edital pela lista. */
interface NoticeDrawerNavigation {
  noticeDrawer?: boolean;
}
const NOTICE_DRAWER_STATE: NoticeDrawerNavigation = { noticeDrawer: true };

function positiveId(text: string | null): number | null {
  if (!text || !/^\d+$/.test(text)) return null;
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function SearchScreen() {
  const [params, setParams] = useSearchParams();
  const sphere = useOutletContext<CatalogSphere>();
  const location = useLocation();
  const navigate = useNavigate();
  const account = useTenderAccountKey();
  const paramsText = params.toString();
  const state = useMemo(() => ({ ...parseSearchParams(new URLSearchParams(paramsText)), spheres: [] }), [paramsText]);
  const { filters, editFilters, resetFilters } = useSearchFilterDraft<SearchState>(state);
  const todayIso = getLocalTodayIso();
  const newInMySearches = params.get('minhasBuscas') === '1';
  const source = params.get('fonte');
  const canUseLive = !newInMySearches && state.savedSearchId === null && !state.favoritesOnly && state.trackingStatuses.length === 0;
  const tryOfficial = canUseLive && source !== 'acervo' && (source !== null || toSearchParams(state).size > 0);
  // A API recebe o estado com o prazo mínimo (hoje + 3 dias), salvo as exceções da regra.
  const { apiQuery, minimumFilterApplied } = useMemo(() => {
    const effective = newInMySearches ? { ...state, openOnly: true, hideDiscarded: false, includeClosingSoon: true } : withMinimumDeadline(state, todayIso);
    const query = new URLSearchParams(queryWithCatalogSphere(toApiQuery(effective), sphere));
    if (newInMySearches) query.set('newInMySearches', 'true');
    if (tryOfficial) query.set('source', 'auto');
    return {
      apiQuery: query.toString(),
      minimumFilterApplied: !newInMySearches && effective !== state,
    };
  }, [state, todayIso, sphere, newInMySearches, tryOfficial]);
  const localId = positiveId(params.get(NOTICE_URL_PARAM));
  const pncpControl = params.get(PNCP_NOTICE_PARAM);
  const resolved = useQuery({
    queryKey: ['tenders', 'notice', 'resolve', account, sphere, pncpControl],
    queryFn: ({ signal }) => resolvePncpNotice(pncpControl!, sphere, signal),
    enabled: localId === null && pncpControl !== null,
    retry: false,
    staleTime: 60_000,
  });
  const noticeId = localId ?? resolved.data?.id ?? null;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchEdited, setSearchEdited] = useState(false);
  const [savingSearch, setSavingSearch] = useState<string>();
  const [savedQuery, setSavedQuery] = useState<{ query: string; matches: boolean }>();
  const resultsHeader = useRef<HTMLDivElement>(null);

  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const savedSearches = useQuery({
    queryKey: tendersQueryKeys.savedSearchesBySphere(sphere),
    queryFn: () => fetchSavedSearches(sphere),
    enabled: state.savedSearchId !== null,
  });
  const { result: results, data, showingLastResult, page, perPage, hasNext, waitingForPage, changePaging } =
    useSearchListPage(apiQuery, tendersQueryKeys.noticeList, fetchInteractiveNotices);
  useFirstContentMark(results.isSuccess && !results.isPlaceholderData);

  const applyState = useCallback((next: SearchState, selectedSource = source) => {
    const nextParams = toSearchParams(next);
    nextParams.set('sphere', sphere);
    if (newInMySearches) nextParams.set('minhasBuscas', '1');
    if (selectedSource) nextParams.set('fonte', selectedSource);
    setListPaging(nextParams, { page: 1, perPage });
    setParams(nextParams);
  }, [setParams, source, sphere, perPage, newInMySearches]);
  const officialRequirements = data?.officialRequirements ?? [];
  const sourceButton = tryOfficial && (data?.partial || isPncpLiveUnavailable(results.error)) && <Button type="button" variant="secondary"
    size="sm" onClick={() => applyState(state, 'acervo')}>Buscar no acervo</Button>;

  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const closeNotice = useCallback(() => {
    if ((location.state as NoticeDrawerNavigation | null)?.noticeDrawer) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete(NOTICE_URL_PARAM);
    next.delete(PNCP_NOTICE_PARAM);
    setParams(next, { replace: true });
  }, [location.state, navigate, params, setParams]);

  const appliedChips = filterChips(state, {
    ...lookups,
    savedSearchName: (id) => savedSearches.data?.find((search) => search.id === id)?.name,
  });
  const chips = appliedChips.filter(({ key }) => key !== 'number' && (key !== 'q' || state.terms.length === 0));
  const canClear = appliedChips.length > 0;
  const regularSearch = !newInMySearches && state.savedSearchId === null;
  const saveValues = regularSearch && !searchEdited && filters === state && data?.parsedQuery && !showingLastResult
    ? noticeSearchToForm(state, data.parsedQuery) : null;
  const items = data?.items ?? [];
  const sortOptions = NOTICE_SORTS.filter((sort) => sort !== 'relevance' || hasSearchText(state));

  const detailLinkFor = (notice: SearchNoticeItem) => {
    const next = new URLSearchParams(params);
    next.delete(NOTICE_URL_PARAM);
    next.delete(PNCP_NOTICE_PARAM);
    if (notice.id !== null) next.set(NOTICE_URL_PARAM, String(notice.id));
    else if (notice.pncpControlNumber) next.set(PNCP_NOTICE_PARAM, notice.pncpControlNumber);
    return { search: `?${next.toString()}` };
  };

  const filtersPanel = (
    <SearchFiltersPanel
      state={filters}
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
  if (results.isPending) {
    content = <LoadingBlock label="Buscando editais…" />;
  } else if (!data) {
    content = (
      <LoadError
        title="Não foi possível buscar os editais"
        message={results.error?.message ?? 'Tente de novo em instantes.'}
        onRetry={() => void results.refetch()}
        retrying={results.isFetching}
      />
    );
  } else if (items.length === 0) {
    const savedSearch = savedSearches.data?.find((search) => search.id === state.savedSearchId);
    const criteriaReady = state.savedSearchId === null || savedSearch !== undefined;
    const states = savedSearch?.states ?? state.states;
    const municipalityCodes = savedSearch?.cityIbgeCodes ?? state.municipalityCodes;
    const contractParams = toContractSearchParams({
      ...DEFAULT_CONTRACT_SEARCH_STATE, states, municipalityCodes,
      q: savedSearch ? savedSearch.excludedTerms.map((term) => `-"${term.replace(/"/g, '')}"`).join(' ') : state.q,
      terms: savedSearch?.terms ?? state.terms,
      termsMode: savedSearch?.termsMode ?? state.termsMode,
    });
    contractParams.set('sphere', sphere);
    content = (
      <EmptyState
        icon={SearchX}
        title={page > 1 ? 'Esta página está vazia.' : data.source === 'pncp'
          ? data.partial ? 'A consulta parcial não encontrou resultados.' : 'Nenhum resultado na fonte oficial para este recorte.'
          : 'Nenhum resultado no acervo para este recorte.'}
        action={(
          <>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {page > 1 && <Button type="button" variant="secondary" size="sm" onClick={() => changePaging({ page: 1, perPage })}>Primeira página</Button>}
              {canClear && (
                <Button type="button" variant="secondary" size="sm" onClick={() => applyState(clearAllFilters(state))}>
                  Limpar filtros
                </Button>
              )}
              {criteriaReady && <Link to={`/contratos?${contractParams}`} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Procurar em Contratos</Link>}
              <Button type="button" variant="ghost" size="sm"
                onClick={() => {
                  const field = document.getElementById('tenders-local-search');
                  if (field instanceof HTMLInputElement) { field.focus(); field.select(); }
                }}>Abrir CNPJ</Button>
            </div>
            {data.source !== 'pncp' && page === 1 && !results.isPlaceholderData && (
              <SearchCoverageDetails dataset="notices" scope={sphere} municipalityCodes={municipalityCodes}
                stateCodes={states} modalityIds={savedSearch?.modalities ?? state.modalities} year={criteriaReady ? state.purchaseYear : null}
                publishedFrom={criteriaReady ? state.publishedFrom : null} publishedTo={criteriaReady ? state.publishedTo : null} />
            )}
          </>
        )}
      />
    );
  } else {
    content = (
      <ul className="grid gap-3">
        {items.map((notice) => (
          <li key={notice.pncpControlNumber ?? notice.id}>
            <NoticeCard notice={notice} detailLink={detailLinkFor(notice)} detailLinkState={NOTICE_DRAWER_STATE} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="scrollbar-thin flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
      <div className="shrink-0">
        <PageHeader title="Editais" subtitle={newInMySearches ? 'Editais novos nas suas buscas salvas.' : 'Encontre oportunidades e acompanhe as etapas em Meus editais.'}
          action={newInMySearches ? <Link to={`/buscar?sphere=${sphere}`} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todos os editais</Link> : undefined} />
        <TenderSearchForm
          showCompanySuggestions={regularSearch}
          onDraftChange={setSearchEdited}
          key={JSON.stringify([account, state.q, state.terms, state.termsMode, state.number, state.savedSearchId, newInMySearches])}
          label="Buscar editais por objeto, número, processo ou número de controle"
          order={{
            value: sortOptions.includes(state.sort) ? state.sort : state.openOnly ? 'closingAsc' : 'publishedDesc',
            options: sortOptions.map((value) => ({ value, label: NOTICE_SORT_LABELS[value] })),
            onChange: (sort) => applyState({ ...state, sort }),
          }}
          applied={state}
          appliedNumber={state.number}
          onSearch={(search, number) => {
            const next = withFilters(filters, { ...search, number, savedSearchId: null });
            if ((next.publishedFrom && next.publishedTo && next.publishedFrom > next.publishedTo) ||
                (next.closingFrom && next.closingTo && next.closingFrom > next.closingTo)) return false;
            resetFilters();
            closeFilters();
            if (source === 'auto' && page === 1 && toSearchParams(next).toString() === toSearchParams(state).toString()) {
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

      <div className="mt-3 flex min-h-64 flex-1 items-start gap-3">
        <ResponsiveSearchFilters open={filtersOpen} onClose={closeFilters}>
          {filtersPanel}
        </ResponsiveSearchFilters>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 self-stretch">
          {canClear && <div className="scrollbar-thin max-h-24 shrink-0 overflow-y-auto">
            <FilterChips chips={chips} canClear={canClear} onRemove={applyState} onClearAll={() => {
              resetFilters();
              applyState(clearAllFilters(state), null);
            }} />
          </div>}

          <div ref={resultsHeader} tabIndex={-1} className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
              {data?.source === 'pncp' ? 'Editais da fonte oficial' : data && (officialRequirements.length > 0 || source === 'acervo') ? 'Editais do acervo' : 'Editais'}
              {results.isFetching && !results.isPending && (
                <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {sourceButton}
              {saveValues && savedQuery?.query === apiQuery && (
                <span role="status" className="text-sm">
                  {savedQuery.matches ? 'Busca salva' : 'Busca salva com alterações'} ·{' '}
                  <Link to="/buscas" className="font-medium text-teal-700 underline dark:text-teal-300">Ver buscas</Link>
                </span>
              )}
              {saveValues && !(savedQuery?.query === apiQuery && savedQuery.matches) && (
                <Button type="button" size="sm" variant="secondary" onClick={() => setSavingSearch(apiQuery)}
                  icon={<Bookmark size={15} aria-hidden="true" />}>Salvar busca</Button>
              )}
            </div>
          </div>

          <ListScrollArea label="Editais" resetKey={`${apiQuery}:${page}:${perPage}`} className="flex flex-col gap-2">
            {data?.partial && <p className="text-sm text-slate-600 dark:text-slate-300">
              Consulta parcial à fonte oficial. Um período menor pode ajudar a consultar todos os registros do recorte.
            </p>}
            {minimumFilterApplied && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <Clock size={14} className="shrink-0" aria-hidden="true" />
                <span>
                  Prazo mínimo de {MIN_DAYS_TO_CLOSE} dias. A lista inclui editais que encerram a partir de {formatIsoDate(minimumClosingDate(todayIso)).slice(0, 5)}.
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => applyState(withFilters(state, { includeClosingSoon: true }))}
                  className="!text-inherit"
                >
                  Incluir prazos mais curtos
                </Button>
              </p>
            )}

            {showingLastResult && <RetainedListNotice message="Exibindo a última consulta. A atualização falhou."
              onRetry={() => void results.refetch()} retrying={results.isFetching} />}
            {content}
          </ListScrollArea>
          <div className="shrink-0">
            <ListPagination page={page} perPage={perPage} hasNext={hasNext} pending={results.isPending || waitingForPage}
              onChange={(paging) => {
                resultsHeader.current?.focus({ preventScroll: true });
                changePaging(paging);
              }} />
          </div>
        </div>
      </div>

      {savingSearch === apiQuery && saveValues && (
        <ScreenBoundary>
          <Suspense fallback={<p role="status">Abrindo formulário…</p>}>
            <SavedSearchFormDialog
              key={account}
              target={{ initialValues: saveValues, fromNotices: true }}
              onClose={() => setSavingSearch(undefined)}
              onSaved={(_, matches) => setSavedQuery({ query: apiQuery, matches })}
            />
          </Suspense>
        </ScreenBoundary>
      )}

      <Drawer open={noticeId !== null || pncpControl !== null} title="Detalhe do edital" onClose={closeNotice}>
        {noticeId === null && pncpControl !== null && (resolved.isError
          ? <LoadError title="Não foi possível abrir o edital" message={resolved.error.message}
              onRetry={() => void resolved.refetch()} retrying={resolved.isFetching} />
          : <LoadingBlock label="Consultando edital na fonte oficial…" layout="detail" />)}
        {noticeId !== null && (
          <ScreenBoundary key={noticeId}>
            <Suspense fallback={<LoadingBlock label="Carregando detalhes do edital…" layout="detail" />}>
              <NoticeDetailView noticeId={noticeId} />
            </Suspense>
          </ScreenBoundary>
        )}
      </Drawer>
    </section>
  );
}
