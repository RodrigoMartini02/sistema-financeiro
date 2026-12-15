import { lazy, Suspense, useCallback, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Loader2, SearchX } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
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
import { fetchInteractiveNotices, resolvePncpNotice } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { fetchSavedSearches } from '../services/savedSearchesService';
import { useTenderAccountKey } from '../hooks/useTenderAccess';
import { NOTICE_SORTS, type SearchNoticeItem } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { hasSearchText } from '../utils/searchKeywords';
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

const PNCP_NOTICE_PARAM = 'editalPncp';
const TOP_FILTER_CHIPS = new Set([
  'state', 'municipality', 'purchaseYear', 'published', 'closing', 'proposalStatus',
  'openOnly', 'modality', 'agency', 'situation', 'value', 'number',
]);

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
  const todayIso = getLocalTodayIso();
  const newInMySearches = params.get('minhasBuscas') === '1';
  const source = params.get('fonte');
  const canUseLive = !newInMySearches && state.savedSearchId === null && !state.favoritesOnly && state.trackingStatuses.length === 0;
  const live = canUseLive && source !== 'acervo' && (source === 'pncp' || toSearchParams(state).size > 0);
  // A API recebe o estado com o prazo mínimo (hoje + 3 dias), salvo as exceções da regra.
  const { apiQuery, minimumFilterApplied } = useMemo(() => {
    const effective = newInMySearches ? { ...state, openOnly: true, hideDiscarded: false, includeClosingSoon: true } : withMinimumDeadline(state, todayIso);
    const query = new URLSearchParams(queryWithCatalogSphere(toApiQuery(effective), sphere));
    if (newInMySearches) query.set('newInMySearches', 'true');
    if (live) query.set('source', 'pncp');
    return {
      apiQuery: query.toString(),
      minimumFilterApplied: !newInMySearches && effective !== state,
    };
  }, [state, todayIso, sphere, newInMySearches, live]);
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
    if (selectedSource) nextParams.set('fonte', selectedSource);
    setListPaging(nextParams, { page: 1, perPage });
    setParams(nextParams);
  }, [setParams, source, sphere, perPage]);
  const sourceButton = canUseLive && (live || source === 'acervo') && <Button type="button" variant="secondary" size="sm"
    onClick={() => applyState(state, live ? 'acervo' : 'pncp')}>{live ? 'Buscar no acervo' : 'Consultar fonte oficial'}</Button>;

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

  const activeChips = filterChips(state, {
    ...lookups,
    savedSearchName: (id) => savedSearches.data?.find((search) => search.id === id)?.name,
  });
  const chips = activeChips.filter(({ key }) => !TOP_FILTER_CHIPS.has(key.split(':')[0]!));
  const canClear = activeChips.length > 0 || hasSearchText(state);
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
  if (results.isPending) {
    content = <LoadingBlock label="Buscando editais…" />;
  } else if (!data) {
    content = (
      <LoadError
        title="Não foi possível buscar os editais"
        message={live && results.error?.status === 503
          ? 'A fonte oficial está indisponível. Busque no acervo ou refine a consulta por UF, município ou CNPJ do órgão.'
          : results.error?.message ?? 'Tente de novo em instantes.'}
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
              <button type="button" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300"
                onClick={() => {
                  const field = document.getElementById('tenders-local-search');
                  if (field instanceof HTMLInputElement) { field.focus(); field.select(); }
                }}>Abrir CNPJ</button>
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
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="shrink-0">
        <PageHeader title="Editais" subtitle={newInMySearches ? 'Editais novos nas suas buscas salvas.' : 'Encontre oportunidades e acompanhe as etapas em Meus editais.'}
          action={newInMySearches ? <Link to={`/buscar?sphere=${sphere}`} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todos os editais</Link> : undefined} />
        <TenderSearchForm
          key={JSON.stringify([account, state.q, state.terms, state.termsMode, state.number, state.savedSearchId, newInMySearches])}
          label="Buscar editais por objeto, número, processo ou número de controle"
          order={{
            value: sortOptions.includes(state.sort) ? state.sort : state.openOnly ? 'closingAsc' : 'publishedDesc',
            options: sortOptions.map((value) => ({ value, label: NOTICE_SORT_LABELS[value] })),
            onChange: (sort) => applyState({ ...state, sort }),
          }}
          applied={state}
          appliedNumber={state.number}
          onSearch={(search, number = '') => applyState(withFilters(state, { ...search, number, savedSearchId: null }), source ?? 'pncp')}
        />

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {filtersPanel}
          {canClear && chips.length === 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={() => applyState(clearAllFilters(state))}>Limpar tudo</Button>
          )}
        </div>
        {chips.length > 0 && <div className="scrollbar-thin mt-2 max-h-16 overflow-y-auto">
          <FilterChips chips={chips} onRemove={applyState} onClearAll={() => applyState(clearAllFilters(state))} />
        </div>}
      </div>

      <div className="mt-3 flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <div ref={resultsHeader} tabIndex={-1} className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
            {data?.source === 'pncp' ? 'Editais da fonte oficial' : 'Editais'}
            {results.isFetching && !results.isPending && (
              <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />
            )}
          </p>
          {sourceButton}
        </div>

        <ListScrollArea label="Editais" resetKey={`${apiQuery}:${page}:${perPage}`} className="flex flex-1 flex-col gap-3">
          {data?.partial && <p className="text-sm text-slate-600 dark:text-slate-300">
            Consulta parcial à fonte oficial. Um período menor pode ajudar a consultar todos os registros do recorte.
          </p>}
          {minimumFilterApplied && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <Clock size={14} className="shrink-0" aria-hidden="true" />
              <span>
                Prazo mínimo de {MIN_DAYS_TO_CLOSE} dias. A lista inclui editais que encerram a partir de {formatIsoDate(minimumClosingDate(todayIso)).slice(0, 5)}.
              </span>
              <button
                type="button"
                onClick={() => applyState(withFilters(state, { includeClosingSoon: true }))}
                className="tenders-control-chip rounded font-semibold underline underline-offset-2 hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
              >
                Incluir prazos mais curtos
              </button>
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
