import { useState } from 'react';
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Bell, BellOff, MoreVertical, Plus, Radar, Search, X } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Drawer } from '@ui/components/drawer';
import { EmptyState } from '@ui/components/EmptyState';
import { useConfirm } from '@ui/context/ConfirmContext';
import { CompactTable, ListScrollArea } from '../components/ListView';
import { CompetitorFormDialog, type CompetitorFormTarget } from '../components/CompetitorFormDialog';
import { ContractCardList } from '../components/ContractCardList';
import { ListPagination } from '../components/ListPagination';
import { ContractsUpdating, LoadError, LoadingBlock, RetainedListNotice } from '../components/LoadStates';
import { PageHeader } from '../components/PageHeader';
import { useCompetitorSummaries, useCompetitors, usePatchCompetitor, useRemoveCompetitor } from '../hooks/useCompetitors';
import { useSearchListPage } from '../hooks/useSearchListPage';
import { DEFAULT_CATALOG_SPHERE, queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import type { Competitor, CompetitorSummary } from '../types';
import { fetchContracts } from '../services/contractsService';
import { tendersQueryKeys } from '../services/queryKeys';
import { isContractStoreUpdating } from '../services/tendersApiError';
import { contractPath } from '../utils/contractKey';
import { competitorLimitText, competitorTitle } from '../utils/competitors';
import { formatIsoDateTime, getBrasiliaTodayIso } from '../utils/dates';
import { formatCnpj } from '../utils/labels';
import { DEFAULT_LIST_PAGE_SIZE, setListPaging } from '../utils/listPaging';
import { formatMoneyValue } from '../utils/money';
import { cnpjFromSearchText } from '../utils/cnpj';

type SortKey = 'name' | 'total' | 'active' | 'last30Days' | 'expiring90Days' | 'activeValue' | 'lastPublishedAt' | 'financialAmendments';
const number = (value: number | undefined) => value === undefined ? '—' : value.toLocaleString('pt-BR');
const CONTRACT_SEARCH_PARAM = 'buscarContratos';

function CompetitorContractSearch({ term, onSearch }: { term: string; onSearch: (term: string) => void }) {
  const [value, setValue] = useState(term);
  return (
    <form role="search" aria-label="Contratos da empresa" className="flex w-full max-w-sm items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        const text = value.trim();
        setValue(text);
        onSearch(text);
      }}>
      <input type="search" aria-label="Buscar contratos da empresa" placeholder="Cliente, contrato, edital ou processo"
        value={value} onChange={(event) => setValue(event.target.value)} maxLength={120}
        className="ui-field w-full min-w-0 border bg-white dark:bg-slate-800" />
      {(value || term) && <Button type="button" size="sm" variant="secondary" aria-label="Limpar busca" title="Limpar busca"
        icon={<X size={16} aria-hidden="true" />} onClick={() => {
          setValue('');
          onSearch('');
        }} />}
      <Button type="submit" size="sm" variant="secondary" aria-label="Buscar" title="Buscar" icon={<Search size={16} aria-hidden="true" />} />
    </form>
  );
}

function CompetitorContracts({ competitor, summary, sphere }: {
  competitor: Competitor;
  summary: CompetitorSummary | undefined;
  sphere: CatalogSphere;
}) {
  const { state } = useLocation();
  const [urlParams, setUrlParams] = useSearchParams();
  const term = urlParams.get(CONTRACT_SEARCH_PARAM) ?? '';
  const params = new URLSearchParams({
    supplierCnpj: competitor.cnpj,
    includeClosed: 'true',
    sort: 'publishedDesc',
  });
  if (term) params.set('supplierSearch', term);
  const query = queryWithCatalogSphere(params.toString(), sphere);
  const { result, data, showingLastResult, page, perPage, hasNext, waitingForPage, changePaging } = useSearchListPage(
    query, tendersQueryKeys.contractList, fetchContracts,
  );
  const retry = () => void result.refetch();
  function search(value: string) {
    if (value === term) return;
    const next = new URLSearchParams(urlParams);
    if (value) next.set(CONTRACT_SEARCH_PARAM, value);
    else next.delete(CONTRACT_SEARCH_PARAM);
    setListPaging(next, { page: 1, perPage });
    setUrlParams(next, { replace: true, state });
  }
  const metrics = [
    ['Contratos', number(summary?.total)],
    ['Vigentes', number(summary?.active)],
    ['Vencendo em 90 dias', number(summary?.expiring90Days)],
    ['Valor vigente', formatMoneyValue(summary?.activeValue ?? null)],
  ];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-medium">{competitorTitle(competitor, summary)}</h2><p>{formatCnpj(competitor.cnpj)}</p></div>
        <CompetitorContractSearch term={term} onSearch={search} />
      </div>
      <dl className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <dt className="text-xs">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>
        </div>)}
      </dl>
      <section aria-label="Contratos da empresa" className="flex min-h-0 flex-1 flex-col gap-3">
        <ListScrollArea label="Contratos da empresa" resetKey={`${query}:${page}:${perPage}`} className="flex flex-col gap-3">
          {showingLastResult && <RetainedListNotice message="Exibindo a última consulta. A atualização falhou."
            onRetry={retry} retrying={result.isFetching} />}
          {data ? (
            data.items.length ? <ContractCardList items={data.items} todayIso={getBrasiliaTodayIso()} detailLinkFor={contractPath} />
              : <p className="text-sm text-slate-600 dark:text-slate-300">
                {page > 1 ? 'Esta página está vazia.' : term
                  ? 'Nenhum contrato corresponde à busca.'
                  : 'Nenhum contrato encontrado para esta empresa na esfera selecionada.'}
              </p>
          ) : result.isPending ? <LoadingBlock label="Carregando contratos…" /> : isContractStoreUpdating(result.error) ? (
            <ContractsUpdating message={result.error?.message} onRetry={retry} retrying={result.isFetching} />
          ) : <LoadError message={result.error?.message ?? 'Não foi possível buscar os contratos.'} onRetry={retry} retrying={result.isFetching} />}
        </ListScrollArea>
        {data && (data.items.length > 0 || page > 1) && (
          <div className="shrink-0">
            <ListPagination page={page} perPage={perPage} hasNext={hasNext} pending={waitingForPage}
              onChange={(paging) => changePaging(paging, { replace: true, state })} />
          </div>
        )}
      </section>
    </div>
  );
}

export function CompetitorsScreen() {
  const sphere = useOutletContext<CatalogSphere>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const list = useCompetitors();
  const items = list.data?.items ?? [];
  const limit = list.data?.limit ?? 30;
  const summaries = useCompetitorSummaries(sphere, list.data?.items.length !== 0);
  const confirm = useConfirm();
  const remove = useRemoveCompetitor();
  const patch = usePatchCompetitor();
  const [formTarget, setFormTarget] = useState<CompetitorFormTarget | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; direction: 'ascending' | 'descending' }>({ key: 'expiring90Days', direction: 'descending' });
  const current = cnpjFromSearchText(params.get('cnpj') ?? '');
  const byCnpj = new Map(summaries.data?.items.map((summary) => [summary.cnpj, summary]));
  const sortValue = (item: Competitor, key: SortKey): number | string => {
    if (key === 'name') return competitorTitle(item, byCnpj.get(item.cnpj));
    if (key === 'financialAmendments') return byCnpj.get(item.cnpj)?.financialAmendments?.count ?? -1;
    return byCnpj.get(item.cnpj)?.[key] ?? (key === 'lastPublishedAt' ? '' : 0);
  };
  const rows = [...items].sort((left, right) => {
    const a = sortValue(left, sort.key);
    const b = sortValue(right, sort.key);
    const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'pt-BR');
    return (sort.direction === 'ascending' ? order : -order) || left.cnpj.localeCompare(right.cnpj);
  });
  const handleRemove = async (item: Competitor) => {
    if (await confirm({ title: 'Deixar de acompanhar', message: 'Remover ' + competitorTitle(item, byCnpj.get(item.cnpj)) + ' dos seus concorrentes?', confirmLabel: 'Remover', variant: 'danger' })) remove.mutate(item.cnpj);
  };
  const sortColumn = (key: SortKey) => ({
    sort: sort.key === key ? sort.direction : undefined,
    onSort: () => setSort({ key, direction: sort.key === key && sort.direction === 'descending' ? 'ascending' : 'descending' }),
  });
  const openCompetitor = ({ cnpj }: Competitor) => {
    const next = new URLSearchParams(params);
    next.set('cnpj', cnpj);
    next.delete(CONTRACT_SEARCH_PARAM);
    setListPaging(next, { page: 1, perPage: DEFAULT_LIST_PAGE_SIZE });
    setParams(next, { state: { competitorDrawer: true } });
  };
  const open = list.isSuccess && items.length < limit;
  const add = <Button type="button" size="sm" onClick={() => setFormTarget({ mode: 'add' })} disabled={!open} icon={<Plus size={16} />}>Adicionar concorrente</Button>;
  const selected = rows.find(({ cnpj }) => cnpj === current);

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader title="Concorrentes" subtitle={list.data ? competitorLimitText(items.length, limit) + ' acompanhados nesta conta.' : 'Acompanhe fornecedores e oportunidades de vencimento.'} action={items.length ? add : undefined} />
      {list.isPending && <LoadingBlock label="Carregando concorrentes…" />}
      {list.isError && <LoadError message={list.error.message} onRetry={() => void list.refetch()} retrying={list.isFetching} />}
      {list.isSuccess && !items.length && <EmptyState icon={Radar} title="Nenhum concorrente acompanhado" description="Adicione um fornecedor para ver contratos e receber avisos de novas publicações." action={add} />}
      {(remove.error || patch.error) && <LoadError message={(remove.error ?? patch.error)!.message} />}
      {rows.length > 0 && <>
        {summaries.isPending && <p role="status" className="mb-2 text-xs text-slate-600 dark:text-slate-300">Carregando indicadores…</p>}
        {summaries.isError && <LoadError message={summaries.error.message} onRetry={() => void summaries.refetch()} retrying={summaries.isFetching} />}
        <CompactTable scrollRows items={rows} label="Concorrentes acompanhados" getKey={(item) => item.cnpj}
          rowAction={{ label: (item) => `Ver contratos de ${competitorTitle(item, byCnpj.get(item.cnpj))}`, run: openCompetitor }} columns={[
          { key: 'name', label: 'Nome / apelido', ...sortColumn('name'), render: (item) => <span className="font-semibold">{competitorTitle(item, byCnpj.get(item.cnpj))}</span> },
          { key: 'cnpj', label: 'CNPJ', render: (item) => <span className="whitespace-nowrap">{formatCnpj(item.cnpj)}</span> },
          ...(['total', 'active', 'last30Days', 'expiring90Days'] as const).map((key, index) => ({
            key, label: ['Contratos', 'Vigentes', 'Novos 30d', 'Vencendo 90d'][index]!, ...sortColumn(key),
            render: (item: Competitor) => number(byCnpj.get(item.cnpj)?.[key]),
          })),
          ...(sphere === DEFAULT_CATALOG_SPHERE ? [{
            key: 'financialAmendments', label: 'Aditivos de valor', ...sortColumn('financialAmendments'),
            render: (item: Competitor) => {
              const metric = byCnpj.get(item.cnpj)?.financialAmendments;
              if (!metric) return <span className="text-xs">Sem conferência</span>;
              return <span className="whitespace-nowrap tabular-nums">{number(metric.count)}{!metric.complete && (
                <span className="ml-1 text-xs">· parcial</span>
              )}</span>;
            },
          }] : []),
          { key: 'activeValue', label: 'Valor vigente', className: 'min-w-36', ...sortColumn('activeValue'), render: (item) => <span className="whitespace-nowrap">{formatMoneyValue(byCnpj.get(item.cnpj)?.activeValue ?? null)}</span> },
          { key: 'lastPublishedAt', label: 'Último publicado', ...sortColumn('lastPublishedAt'), render: (item) => <span className="whitespace-nowrap">{formatIsoDateTime(byCnpj.get(item.cnpj)?.lastPublishedAt ?? null)}</span> },
          { key: 'notify', label: 'Aviso', render: (item) => <Button type="button" variant="ghost" size="icon" disabled={patch.isPending}
            title={item.notify ? 'Desativar avisos' : 'Ativar avisos'}
            aria-pressed={item.notify} aria-label={'Avisos de ' + competitorTitle(item, byCnpj.get(item.cnpj))}
            onClick={() => patch.mutate({ cnpj: item.cnpj, changes: { notify: !item.notify } })}
            icon={item.notify ? <Bell size={16} aria-hidden="true" /> : <BellOff size={16} aria-hidden="true" />} /> },
          { key: 'actions', label: 'Ações', render: (item) => <details>
            <summary data-button-variant="ghost" data-button-size="icon" className="ui-button grid cursor-pointer list-none place-items-center hover:bg-slate-100 dark:hover:bg-slate-700"
              aria-label="Ações do concorrente" title="Ações do concorrente"><MoreVertical size={16} aria-hidden="true" /></summary>
            <div className="grid min-w-32 gap-2 p-1 text-xs">
              <Button type="button" variant="ghost" size="sm" onClick={() => setFormTarget({ mode: 'edit', competitor: item })}>Editar apelido</Button>
              <Button type="button" variant="ghost" size="sm" className="tenders-destructive" onClick={() => void handleRemove(item)}>Deixar de acompanhar</Button>
            </div>
          </details> },
        ]} />
      </>}
      <Drawer open={Boolean(selected)} title="Concorrente" scrollBody={false}
        onClose={() => {
          if (location.state?.competitorDrawer) {
            navigate(-1);
            return;
          }
          const next = new URLSearchParams(params);
          next.delete('cnpj');
          next.delete(CONTRACT_SEARCH_PARAM);
          setListPaging(next, { page: 1, perPage: DEFAULT_LIST_PAGE_SIZE });
          setParams(next, { replace: true });
        }}>
        {selected && <CompetitorContracts key={`${selected.cnpj}:${sphere}`} competitor={selected}
          summary={byCnpj.get(selected.cnpj)} sphere={sphere} />}
      </Drawer>
      <CompetitorFormDialog target={formTarget} onClose={() => setFormTarget(null)} />
    </section>
  );
}
