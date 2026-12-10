import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Loader2, SearchX, SlidersHorizontal } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { ResponsiveSearchFilters } from '../components/ResponsiveSearchFilters';
import { DetailDrawer } from '../components/DetailDrawer';
import { ListPagination } from '../components/ListPagination';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '@ui/components/EmptyState';
import { Select } from '@ui/components/form';
import { getLocalTodayIso } from '@ui/utils/date';
import { FilterChips } from '../components/FilterChips';
import { LoadError, LoadingBlock, useFirstContentMark } from '../components/LoadStates';
import { NoticeCard } from '../components/NoticeCard';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { SearchFiltersPanel } from '../components/SearchFiltersPanel';
import { TenderSearchForm } from '../components/TenderSearchForm';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useSearchListPage } from '../hooks/useSearchListPage';
import { fetchNotices } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { fetchSavedSearches } from '../services/savedSearchesService';
import { selectedTenderAccount } from '../services/session';
import type { TendersApiError } from '../services/tendersApiError';
import { NOTICE_SORTS, type NoticeListItem } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { SEARCH_SCOPE_PARAM, withSearchInterests } from '../utils/searchKeywords';
import { formatIsoDate } from '../utils/dates';
import { setListPaging } from '../utils/listPaging';
import { NOTICE_SORT_LABELS } from '../utils/labels';
import {
  MIN_DAYS_TO_CLOSE,
  NOTICE_URL_PARAM,
  clearAllFilters,
  closingSoonCountQuery,
  filterChips,
  minimumClosingDate,
  parseSearchParams,
  toApiQuery,
  toSearchParams,
  usesNoticeInterests,
  withFilters,
  withMinimumDeadline,
  type SearchState,
} from '../utils/searchFilters';

const NoticeDetailView = lazy(() => import('../components/NoticeDetailView').then(({ NoticeDetailView }) => ({ default: NoticeDetailView })));

/** Identifica o edital na lista. */
const noticeKey = (notice: NoticeListItem) => notice.id;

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
  const account = selectedTenderAccount();
  const paramsText = params.toString();
  const state = useMemo(() => ({ ...parseSearchParams(new URLSearchParams(paramsText)), spheres: [] }), [paramsText]);
  const todayIso = getLocalTodayIso();
  const newInMySearches = params.get('minhasBuscas') === '1';
  const useInterests = usesNoticeInterests(params);
  // A API recebe o estado com o prazo mínimo (hoje + 3 dias), salvo as exceções da regra.
  const apiQuery = useMemo(() => {
    const effective = newInMySearches ? { ...state, openOnly: true, hideDiscarded: false, includeClosingSoon: true } : withMinimumDeadline(state, todayIso);
    const query = new URLSearchParams(queryWithCatalogSphere(toApiQuery(effective), sphere));
    if (newInMySearches) query.set('newInMySearches', 'true');
    return useInterests ? withSearchInterests(query.toString()) : query.toString();
  }, [state, todayIso, sphere, newInMySearches, useInterests]);
  const closingSoonQuery = useMemo(() => {
    const query = newInMySearches ? null : closingSoonCountQuery(state, todayIso);
    if (query === null) return null;
    return queryWithCatalogSphere(useInterests ? withSearchInterests(query) : query, sphere);
  }, [state, todayIso, sphere, newInMySearches, useInterests]);
  const noticeId = positiveId(params.get(NOTICE_URL_PARAM));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const resultsHeader = useRef<HTMLDivElement>(null);

  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const savedSearches = useQuery({
    queryKey: tendersQueryKeys.savedSearchesBySphere(sphere),
    queryFn: () => fetchSavedSearches(sphere),
    enabled: state.savedSearchId !== null,
  });
  const { result: results, interests, page, perPage, total, lastPage, hasNext, changePaging } =
    useSearchListPage(apiQuery, tendersQueryKeys.noticeList, fetchNotices);
  useFirstContentMark(results.isSuccess && !results.isPlaceholderData);
  // Quantos o prazo mínimo deixou de fora (uma linha por página, só o total).
  const closingSoon = useQuery<number, TendersApiError>({
    queryKey: [...tendersQueryKeys.noticeSearch(closingSoonQuery ?? ''), account, 'closing-soon', results.data?.interests?.updatedAt],
    queryFn: async ({ signal }) => {
      const count = await fetchNotices(closingSoonQuery ?? '', signal, 'total');
      return count.interests?.updatedAt === results.data?.interests?.updatedAt ? count.total ?? 0 : 0;
    },
    enabled: closingSoonQuery !== null && results.isSuccess && !results.isPlaceholderData,
  });
  const hiddenClosingSoon = closingSoonQuery !== null ? (closingSoon.data ?? 0) : 0;

  const applyState = useCallback((next: SearchState, personalized = useInterests) => {
    const nextParams = toSearchParams(next);
    nextParams.set('sphere', sphere);
    nextParams.set(SEARCH_SCOPE_PARAM, personalized ? 'ramo' : 'todos');
    setListPaging(nextParams, { page: 1, perPage });
    setParams(nextParams);
  }, [setParams, sphere, perPage, useInterests]);

  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const closeNotice = useCallback(() => {
    if ((location.state as NoticeDrawerNavigation | null)?.noticeDrawer) {
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete(NOTICE_URL_PARAM);
    setParams(next, { replace: true });
  }, [location.state, navigate, params, setParams]);

  const chips = filterChips(state, {
    ...lookups,
    savedSearchName: (id) => savedSearches.data?.find((search) => search.id === id)?.name,
  });
  const items = results.data?.items ?? [];
  const totalLabel = total === undefined ? undefined : `${total.toLocaleString('pt-BR')} ${total === 1 ? 'edital' : 'editais'}`;
  const sortOptions = NOTICE_SORTS.filter((sort) => sort !== 'relevance' || state.q || interests?.terms.length);

  const detailLinkFor = (id: number) => {
    const next = new URLSearchParams(params);
    next.set(NOTICE_URL_PARAM, String(id));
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

  const sortControl = (
    <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
      Ordenar
      <Select
        value={sortOptions.includes(state.sort) ? state.sort : state.openOnly ? 'closingAsc' : 'publishedDesc'}
        onChange={(event) => {
          const sort = NOTICE_SORTS.find((option) => option === event.target.value);
          if (sort) applyState({ ...state, sort });
        }}
        className="w-[188px]"
      >
        {sortOptions.map((sort) => (
          <option key={sort} value={sort}>
            {NOTICE_SORT_LABELS[sort]}
          </option>
        ))}
      </Select>
    </label>
  );

  let content;
  if (results.isPending) {
    content = <LoadingBlock label="Buscando editais…" />;
  } else if (results.error || !results.data) {
    content = (
      <LoadError
        title="Não foi possível buscar os editais"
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
              <Button type="button" variant="secondary" size="sm" onClick={() => applyState(clearAllFilters(state))}>
                Limpar filtros
              </Button>
            )}
            <Link to={`/contratos?${new URLSearchParams(useInterests ? { sphere } : {
              sphere, [SEARCH_SCOPE_PARAM]: 'todos', q: state.q, modo: state.termsMode.toLowerCase(),
            })}`} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Procurar em Contratos</Link>
            <button type="button" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300"
              onClick={() => {
                const field = document.getElementById('tenders-local-search');
                if (field instanceof HTMLInputElement) { field.focus(); field.select(); }
              }}>Abrir CNPJ</button>
          </>
        )}
      />
    );
  } else {
    content = (
      <ul className="grid gap-3">
        {items.map((notice) => (
          <li key={noticeKey(notice)}>
            <NoticeCard notice={notice} detailLink={detailLinkFor(notice.id)} detailLinkState={NOTICE_DRAWER_STATE} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="flex flex-col">
      <PageHeader title="Editais" subtitle={newInMySearches ? 'Editais novos nas suas buscas salvas.' : 'Encontre oportunidades e acompanhe as etapas em Meus editais.'}
        action={newInMySearches ? <Link to={`/buscar?sphere=${sphere}&${SEARCH_SCOPE_PARAM}=todos`} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todos os editais</Link> : undefined} />
      <TenderSearchForm
        key={JSON.stringify([account, useInterests, state.q, state.termsMode, state.savedSearchId, newInMySearches])}
        label="Buscar editais por palavras-chave ou abrir um CNPJ"
        appliedTerms={useInterests ? interests?.terms : undefined}
        appliedText={useInterests ? undefined : state.q}
        appliedTermsMode={state.termsMode}
        onSearch={(q, termsMode, personal, hasInterests) => {
          const next = withFilters(state, { q, termsMode, savedSearchId: null });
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
        <ResponsiveSearchFilters open={filtersOpen} onClose={closeFilters} subtitle={totalLabel} action="Ver os editais">
          {filtersPanel}
        </ResponsiveSearchFilters>

        <div className="flex min-w-0 flex-1 flex-col gap-3 self-stretch">
          <FilterChips chips={chips} onRemove={applyState} onClearAll={() => applyState(clearAllFilters(state))} />

          <div ref={resultsHeader} tabIndex={-1} className="flex scroll-mt-20 flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
              {totalLabel ?? 'Editais'}
              {results.isFetching && !results.isPending && (
                <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />
              )}
            </p>
            {sortControl}
          </div>

          {hiddenClosingSoon > 0 && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <Clock size={14} className="shrink-0" aria-hidden="true" />
              <span>
                {hiddenClosingSoon.toLocaleString('pt-BR')}{' '}
                {hiddenClosingSoon === 1 ? 'edital encerra' : 'editais encerram'} antes de {formatIsoDate(minimumClosingDate(todayIso)).slice(0, 5)}{' '}
                (menos de {MIN_DAYS_TO_CLOSE} dias) e não {hiddenClosingSoon === 1 ? 'aparece' : 'aparecem'} na lista.
              </span>
              <button
                type="button"
                onClick={() => applyState(withFilters(state, { includeClosingSoon: true }))}
                className="tenders-control-chip rounded font-semibold underline underline-offset-2 hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
              >
                Mostrar
              </button>
            </p>
          )}

          {content}
          <ListPagination page={page} perPage={perPage} lastPage={lastPage} hasNext={hasNext} pending={results.isPending || results.isPlaceholderData}
            onChange={(paging) => {
              resultsHeader.current?.focus({ preventScroll: true });
              resultsHeader.current?.scrollIntoView({ block: 'start' });
              changePaging(paging);
            }} />
        </div>
      </div>

      <DetailDrawer id={noticeId} ids={items.map(noticeKey)} title="Detalhe do edital" onClose={closeNotice}
        onStep={(id) => navigate(detailLinkFor(id), { replace: true, state: location.state })} pageFor={(id) => `/editais/${id}`}>
        {noticeId !== null && (
          <ScreenBoundary key={noticeId}>
            <Suspense fallback={<LoadingBlock label="Carregando detalhes do edital…" layout="detail" />}>
              <NoticeDetailView noticeId={noticeId} inDrawer />
            </Suspense>
          </ScreenBoundary>
        )}
      </DetailDrawer>
    </section>
  );
}
