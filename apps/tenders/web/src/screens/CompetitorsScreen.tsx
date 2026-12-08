import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Bell, BellOff, MoreVertical, Plus, Radar } from 'lucide-react';
import { Button } from '@ui/components/button';
import { EmptyState } from '@ui/components/EmptyState';
import { useConfirm } from '@ui/context/ConfirmContext';
import { CompactTable } from '../components/ListView';
import { CompetitorFormDialog, type CompetitorFormTarget } from '../components/CompetitorFormDialog';
import { DetailDrawer } from '../components/DetailDrawer';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { PageHeader } from '../components/PageHeader';
import { useCompetitorSummaries, useCompetitors, usePatchCompetitor, useRemoveCompetitor } from '../hooks/useCompetitors';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import type { Competitor, CompetitorSummary } from '../types';
import { getLocalTodayIso } from '@ui/utils/date';
import { fetchContracts } from '../services/contractsService';
import { tendersQueryKeys } from '../services/queryKeys';
import { contractPath } from '../utils/contractKey';
import { competitorLimitText, competitorTitle } from '../utils/competitors';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';
import { formatCnpj } from '../utils/labels';
import { formatMoneyValue } from '../utils/money';
import { cnpjFromSearchText } from '../utils/cnpj';

type SortKey = 'name' | 'total' | 'active' | 'last30Days' | 'expiring90Days' | 'activeValue' | 'lastPublishedAt';
const number = (value: number | undefined) => value === undefined ? '—' : value.toLocaleString('pt-BR');
const detailPath = (cnpj: string) => '/concorrentes/' + cnpj;

function CompetitorPreview({ competitor, summary, sphere }: {
  competitor: Competitor;
  summary: CompetitorSummary | undefined;
  sphere: CatalogSphere;
}) {
  const params = new URLSearchParams({
    supplierCnpj: competitor.cnpj,
    expiryFrom: getLocalTodayIso(),
    sort: 'expiryAsc',
    page: '1',
    perPage: '5',
  });
  const query = queryWithCatalogSphere(params.toString(), sphere);
  const upcoming = useQuery({
    queryKey: tendersQueryKeys.contractSearch(query),
    queryFn: ({ signal }) => fetchContracts(query, signal),
    staleTime: 60_000,
  });
  const metrics = [
    ['Contratos', number(summary?.total)],
    ['Vigentes', number(summary?.active)],
    ['Vencendo em 90 dias', number(summary?.expiring90Days)],
    ['Valor vigente', formatMoneyValue(summary?.activeValue ?? null)],
  ];
  return (
    <div className="grid gap-4">
      <div><h2 className="text-lg font-bold">{competitorTitle(competitor, summary)}</h2><p>{formatCnpj(competitor.cnpj)}</p></div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map(([label, value]) => <div key={label} className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <dt className="text-xs">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>
        </div>)}
      </dl>
      <section aria-label="Próximos vencimentos">
        <h3 className="mb-2 font-semibold">Próximos vencimentos</h3>
        {upcoming.isPending ? <LoadingBlock label="Carregando vencimentos…" /> : upcoming.isError ? (
          <LoadError message={upcoming.error.message} onRetry={() => void upcoming.refetch()} retrying={upcoming.isFetching} />
        ) : upcoming.data.items.length ? (
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {upcoming.data.items.slice(0, 5).map((contract) => (
              <li key={contract.pncpControlNumber} className="flex items-center justify-between gap-3 py-2 text-sm">
                <Link to={contractPath(contract.pncpControlNumber)} className="line-clamp-2 font-medium hover:underline">{contract.contractObject}</Link>
                <span className="shrink-0 tabular-nums">{formatIsoDate(contract.expiresOn ?? '')}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-600 dark:text-slate-300">Nenhum vencimento futuro neste recorte.</p>}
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
  const detailLink = (cnpj: string) => {
    const next = new URLSearchParams(params);
    next.set('cnpj', cnpj);
    return { search: '?' + next.toString() };
  };
  const open = list.isSuccess && items.length < limit;
  const add = <Button type="button" size="sm" onClick={() => setFormTarget({ mode: 'add' })} disabled={!open} icon={<Plus size={16} />}>Adicionar concorrente</Button>;
  const selected = rows.find(({ cnpj }) => cnpj === current);

  return (
    <section className="min-w-0">
      <PageHeader title="Concorrentes" subtitle={list.data ? competitorLimitText(items.length, limit) + ' acompanhados nesta conta.' : 'Acompanhe fornecedores e oportunidades de vencimento.'} action={items.length ? add : undefined} />
      {list.isPending && <LoadingBlock label="Carregando concorrentes…" />}
      {list.isError && <LoadError message={list.error.message} onRetry={() => void list.refetch()} retrying={list.isFetching} />}
      {list.isSuccess && !items.length && <EmptyState icon={Radar} title="Nenhum concorrente acompanhado" description="Adicione um fornecedor para ver contratos e receber avisos de novas publicações." action={add} />}
      {(remove.error || patch.error) && <LoadError message={(remove.error ?? patch.error)!.message} />}
      {rows.length > 0 && <>
        {summaries.isPending && <p role="status" className="mb-2 text-xs text-slate-600 dark:text-slate-300">Carregando indicadores…</p>}
        {summaries.isError && <LoadError message={summaries.error.message} onRetry={() => void summaries.refetch()} retrying={summaries.isFetching} />}
        <CompactTable items={rows} label="Concorrentes acompanhados" getKey={(item) => item.cnpj} columns={[
          { key: 'name', label: 'Nome / apelido', ...sortColumn('name'), render: (item) => <Link to={detailLink(item.cnpj)} state={{ competitorDrawer: true }} className="font-semibold hover:underline">{competitorTitle(item, byCnpj.get(item.cnpj))}</Link> },
          { key: 'cnpj', label: 'CNPJ', render: (item) => <span className="whitespace-nowrap">{formatCnpj(item.cnpj)}</span> },
          ...(['total', 'active', 'last30Days', 'expiring90Days'] as const).map((key, index) => ({
            key, label: ['Contratos', 'Vigentes', 'Novos 30d', 'Vencendo 90d'][index]!, ...sortColumn(key),
            render: (item: Competitor) => number(byCnpj.get(item.cnpj)?.[key]),
          })),
          { key: 'activeValue', label: 'Valor vigente', className: 'min-w-36', ...sortColumn('activeValue'), render: (item) => <span className="whitespace-nowrap">{formatMoneyValue(byCnpj.get(item.cnpj)?.activeValue ?? null)}</span> },
          { key: 'lastPublishedAt', label: 'Último publicado', ...sortColumn('lastPublishedAt'), render: (item) => <span className="whitespace-nowrap">{formatIsoDateTime(byCnpj.get(item.cnpj)?.lastPublishedAt ?? null)}</span> },
          { key: 'notify', label: 'Aviso', render: (item) => <button type="button" disabled={patch.isPending} aria-pressed={item.notify} aria-label={'Avisos de ' + competitorTitle(item, byCnpj.get(item.cnpj))}
            onClick={() => patch.mutate({ cnpj: item.cnpj, changes: { notify: !item.notify } })} className="rounded p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700">{item.notify ? <Bell size={16} /> : <BellOff size={16} />}</button> },
          { key: 'actions', label: 'Ações', render: (item) => <details>
            <summary className="cursor-pointer list-none p-1.5" aria-label="Ações do concorrente"><MoreVertical size={16} /></summary>
            <div className="grid min-w-32 gap-2 p-1 text-xs">
              <button type="button" onClick={() => setFormTarget({ mode: 'edit', competitor: item })} className="text-left hover:underline">Editar apelido</button>
              <button type="button" onClick={() => void handleRemove(item)} className="text-left text-red-700 hover:underline dark:text-red-300">Deixar de acompanhar</button>
            </div>
          </details> },
        ]} />
      </>}
      <DetailDrawer id={current} ids={rows.map(({ cnpj }) => cnpj)} title="Concorrente" pageFor={detailPath}
        onStep={(cnpj) => navigate(detailLink(cnpj), { replace: true, state: location.state })}
        onClose={() => {
          if (location.state?.competitorDrawer) { navigate(-1); return; }
          const next = new URLSearchParams(params);
          next.delete('cnpj');
          setParams(next, { replace: true });
        }}>
        {selected && <CompetitorPreview competitor={selected} summary={byCnpj.get(selected.cnpj)} sphere={sphere} />}
      </DetailDrawer>
      <CompetitorFormDialog target={formTarget} onClose={() => setFormTarget(null)} />
    </section>
  );
}
