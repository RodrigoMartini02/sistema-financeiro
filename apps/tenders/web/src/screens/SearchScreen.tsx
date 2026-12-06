import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, Clock, Loader2, Search, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Drawer } from '@ui/components/drawer';
import { DetailDrawer } from '../components/DetailDrawer';
import { ListView } from '../components/ListView';
import { MySearches } from '../components/MySearches';
import { PageHeader } from '../components/PageHeader';
import { Tabs } from '../components/Tabs';
import { TrackAction } from '../components/TrackAction';
import { formatMoneyValue } from '../utils/money';
import { sentenceText } from '../utils/sentenceText';
import { EmptyState } from '@ui/components/EmptyState';
import { Select, ToggleGroup } from '@ui/components/form';
import { getLocalTodayIso } from '@ui/utils/date';
import { FilterChips } from '../components/FilterChips';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { NoticeCard } from '../components/NoticeCard';
import { NoticeDetailView } from '../components/NoticeDetailView';
import { SavedSearchFormDialog, type SavedSearchFormTarget } from '../components/SavedSearchFormDialog';
import { SearchFiltersPanel } from '../components/SearchFiltersPanel';
import { VirtualCardList } from '../components/VirtualCardList';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useInfiniteList } from '../hooks/useInfiniteList';
import { fetchNotices } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { fetchSavedSearches } from '../services/savedSearchesService';
import type { TendersApiError } from '../services/tendersApiError';
import { NOTICE_SORTS, type NoticeListItem, type NoticeSearchResult } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { formatIsoDate } from '../utils/dates';
import { LIST_PAGE_SIZE, withPaging } from '../utils/infiniteList';
import { NOTICE_SORT_LABELS, TERMS_MODE_LABELS } from '../utils/labels';
import { searchStateToForm } from '../utils/savedSearchForm';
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
  withFilters,
  withMinimumDeadline,
  type SearchState,
} from '../utils/searchFilters';

// Editais (escopo, seção 9.4): filtros na URL, chips, cards com rolagem infinita,
// ações rápidas, "Salvar esta busca" e o edital no painel lateral (?edital=).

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
  const paramsText = params.toString();
  const state = useMemo(() => ({ ...parseSearchParams(new URLSearchParams(paramsText)), spheres: [] }), [paramsText]);
  const todayIso = getLocalTodayIso();
  const newInMySearches = params.get('minhasBuscas') === '1';
  // A API recebe o estado com o prazo mínimo (hoje + 3 dias), salvo as exceções da regra.
  const apiQuery = useMemo(() => {
    const effective = newInMySearches ? { ...state, openOnly: true, hideDiscarded: false, includeClosingSoon: true } : withMinimumDeadline(state, todayIso);
    const query = new URLSearchParams(queryWithCatalogSphere(toApiQuery(effective), sphere));
    if (newInMySearches) query.set('newInMySearches', 'true');
    return query.toString();
  }, [state, todayIso, sphere, newInMySearches]);
  const closingSoonQuery = useMemo(() => {
    const query = newInMySearches ? null : closingSoonCountQuery(state, todayIso);
    return query === null ? null : queryWithCatalogSphere(query, sphere);
  }, [state, todayIso, sphere, newInMySearches]);
  const noticeId = positiveId(params.get(NOTICE_URL_PARAM));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<SavedSearchFormTarget | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [text, setText] = useState(state.q);

  // Busca trocada de fora (busca rápida da barra, chip, voltar): o campo acompanha.
  useEffect(() => setText(state.q), [state.q]);

  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const savedSearches = useQuery({
    queryKey: tendersQueryKeys.savedSearchesBySphere(sphere),
    queryFn: () => fetchSavedSearches(sphere),
  });
  const results = useInfiniteList<NoticeListItem, NoticeSearchResult>({
    queryKey: tendersQueryKeys.noticeInfiniteList(apiQuery),
    fetchPage: (page) => fetchNotices(withPaging(apiQuery, { page, perPage: LIST_PAGE_SIZE })),
    getKey: noticeKey,
  });
  // Quantos o prazo mínimo deixou de fora (uma linha por página, só o total).
  const closingSoon = useQuery<NoticeSearchResult, TendersApiError>({
    queryKey: tendersQueryKeys.noticeSearch(closingSoonQuery ?? ''),
    queryFn: () => fetchNotices(closingSoonQuery ?? ''),
    enabled: closingSoonQuery !== null,
  });
  const hiddenClosingSoon = closingSoonQuery !== null ? (closingSoon.data?.total ?? 0) : 0;

  const applyState = useCallback((next: SearchState) => {
    const nextParams = toSearchParams(next);
    nextParams.set('sphere', sphere);
    setParams(nextParams);
  }, [setParams, sphere]);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const closeForm = useCallback(() => setFormTarget(null), []);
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
  const inSavedSearch = state.savedSearchId !== null;
  const firstPage = results.firstPage;
  const total = results.total;
  const totalLabel = firstPage ? `${total.toLocaleString('pt-BR')} ${total === 1 ? 'edital' : 'editais'}` : undefined;
  const sortOptions = NOTICE_SORTS.filter((sort) => sort !== 'relevance' || state.q.trim() !== '');

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const cnpj = cnpjFromSearchText(text);
    if (cnpj) {
      navigate(cnpjPagePath(cnpj));
      return;
    }
    applyState(withFilters(state, { q: text.trim(), savedSearchId: null }));
  };

  const detailLinkFor = (id: number) => {
    const next = new URLSearchParams(params);
    next.set(NOTICE_URL_PARAM, String(id));
    return { search: `?${next.toString()}` };
  };

  const openSaveForm = () => {
    if (!firstPage) return;
    const { values, leftOut } = searchStateToForm(state, firstPage.parsedQuery);
    setFormTarget({ initialValues: values, leftOut });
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
  } else if (results.error || !firstPage) {
    content = (
      <LoadError
        title="Não foi possível buscar os editais"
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
        description={state.openOnly && chips.length === 0 ? 'Você também pode consultar o histórico.' : undefined}
        action={(
          <>
            {chips.length > 0 && (
              <Button type="button" variant="secondary" size="sm" onClick={() => applyState(clearAllFilters(state))}>
                Limpar filtros
              </Button>
            )}
            <Link to={`/contratos?sphere=${sphere}&q=${encodeURIComponent(state.q)}`} className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Procurar em Contratos</Link>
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
      <div className={`transition-opacity ${results.isPlaceholderData ? 'opacity-60' : ''}`}>
        <ListView screen="editais" items={results.items} getKey={noticeKey} label="Editais"
          columns={[
            { key: 'object', label: 'Objeto', render: (notice) => <Link to={detailLinkFor(notice.id)} state={NOTICE_DRAWER_STATE} className="line-clamp-2 font-semibold hover:underline">{sentenceText(notice.procurementObject)}</Link> },
            { key: 'agency', label: 'Órgão / UF', render: (notice) => [notice.agencyName, notice.state].filter(Boolean).join(' · ') },
            { key: 'deadline', label: 'Encerramento', render: (notice) => formatIsoDate(notice.proposalClosesAt?.slice(0, 10) ?? ''), onSort: () => applyState(withFilters(state, { sort: 'closingAsc' })), sort: state.sort === 'closingAsc' ? 'ascending' : undefined },
            { key: 'value', label: 'Valor', render: (notice) => formatMoneyValue(notice.estimatedTotalValue), onSort: () => applyState(withFilters(state, { sort: state.sort === 'valueDesc' ? 'valueAsc' : 'valueDesc' })), sort: state.sort === 'valueDesc' ? 'descending' : state.sort === 'valueAsc' ? 'ascending' : undefined },
            { key: 'tracking', label: 'Pipeline', render: (notice) => <TrackAction notice={notice} external /> },
          ]}
          more={results.hasNextPage ? results.loadMore : undefined} busy={results.isFetchingNextPage}
          cards={<VirtualCardList
          items={results.items}
          getKey={noticeKey}
          renderItem={(notice) => <NoticeCard notice={notice} detailLink={detailLinkFor(notice.id)} detailLinkState={NOTICE_DRAWER_STATE} />}
          total={total}
          hasNextPage={results.hasNextPage}
          isFetchingNextPage={results.isFetchingNextPage}
          onLoadMore={results.loadMore}
          nextPageError={results.nextPageError}
          resetKey={apiQuery}
          label="Editais"
          />}
        />
      </div>
    );
  }

  return (
    <section className="flex flex-col">
      <PageHeader title="Editais" subtitle={newInMySearches ? 'Editais novos nas suas buscas salvas.' : 'Encontre oportunidades e acompanhe os editais no Pipeline.'}
        action={newInMySearches ? <Link to="/buscar" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todos os editais</Link> : undefined} />
      <div className="mb-3"><Tabs tabs={[{ id: 'open', label: 'Abertos' }, { id: 'history', label: 'Histórico' }]}
        active={state.openOnly ? 'open' : 'history'} label="Período dos editais" idPrefix="notices"
        onChange={(tab) => applyState(withFilters(state, { openOnly: tab === 'open', sort: tab === 'open' ? 'closingAsc' : 'publishedDesc' }))} /></div>
      <form role="search" onSubmit={submitSearch} className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Buscar editais por palavras-chave ou abrir um CNPJ</span>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="tenders-local-search"
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Ex.: software "licença de uso" -obra'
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
            onChange={(value) => applyState(withFilters(state, { termsMode: value === 'OU' ? 'OU' : 'E' }))}
            options={[
              { value: 'E', label: TERMS_MODE_LABELS.E },
              { value: 'OU', label: TERMS_MODE_LABELS.OU },
            ]}
          />
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Aspas para frase exata e hífen para excluir: <span className="whitespace-nowrap font-mono">"merenda escolar" -café</span>. Um CNPJ abre a página dele.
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
            <Link to="/buscas" className="font-semibold underline underline-offset-2">
              Ver buscas salvas
            </Link>
          </span>
          <button type="button" onClick={() => setSavedName(null)} aria-label="Fechar aviso" className="ml-auto rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-500/20">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-1 items-start gap-6">
        {/* Altura máxima: a tela menos o que fica acima do painel (barra, busca e
            opções, cerca de 197 px) e o espaço de baixo. Assim o painel nunca passa
            da tela e rola por dentro. */}
        <aside
          aria-label="Filtros"
          className="hidden w-64 shrink-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 lg:block"
        >
          {filtersPanel}
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-3 self-stretch">
          <MySearches items={(savedSearches.data ?? []).map((item) => ({ ...item, count: item.openCount }))}
            active={state.savedSearchId} onSelect={(id) => applyState(withFilters(state, { savedSearchId: id }))}
            onSave={openSaveForm} managePath="/buscas" disabled={!firstPage || inSavedSearch || results.isPlaceholderData}
            loading={savedSearches.isPending} error={savedSearches.error?.message} />
          <FilterChips chips={chips.filter(({ key }) => key !== 'openOnly')} onRemove={applyState} onClearAll={() => applyState(clearAllFilters(state))} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200" aria-live="polite">
              {totalLabel ?? 'Editais'}
              {results.isFetching && !results.isPending && (
                <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                Ordenar
                <Select
                  value={state.sort}
                  onChange={(event) => {
                    const sort = NOTICE_SORTS.find((option) => option === event.target.value);
                    if (sort) applyState(withFilters(state, { sort }));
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
            </div>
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
                className="rounded font-semibold underline underline-offset-2 hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
              >
                Mostrar
              </button>
            </p>
          )}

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
            Ver os editais
          </Button>
        }
      >
        {filtersPanel}
      </Drawer>

      <DetailDrawer id={noticeId} ids={results.items.map(noticeKey)} title="Detalhe do edital" onClose={closeNotice}
        onStep={(id) => navigate(detailLinkFor(id), { replace: true, state: location.state })} pageFor={(id) => `/editais/${id}`}>
        {noticeId !== null && <NoticeDetailView key={noticeId} noticeId={noticeId} inDrawer />}
      </DetailDrawer>

      <SavedSearchFormDialog target={formTarget} onClose={closeForm} onSaved={(saved) => setSavedName(saved.name)} />
    </section>
  );
}
