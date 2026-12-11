import { useQuery } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { ArrowUpRight, TriangleAlert } from 'lucide-react';
import { FunnelCard } from '../components/DashboardBarCards';
import { DashboardCard } from '../components/DashboardCard';
import { DashboardPublications } from '../components/DashboardPublications';
import { CountBars } from '../components/CountBars';
import { LoadError, LoadingBlock, RetainedListNotice, useFirstContentMark } from '../components/LoadStates';
import { PageHeader } from '../components/PageHeader';
import { useCompetitorSummaries } from '../hooks/useCompetitors';
import { fetchDashboard } from '../services/overviewService';
import { tendersQueryKeys } from '../services/queryKeys';
import { tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import type { DashboardActivityView, DashboardInsightsView, DashboardMainView } from '../types';
import type { CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDateTime } from '../utils/dates';

function SummaryTile({ label, count, to }: { label: string; count: number | null; to: string }) {
  return (
    <Link to={to} className="flex min-w-0 items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-brand-400">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</p>
        <p className="mt-2 text-2xl font-bold tabular-nums text-slate-950 dark:text-white">{count?.toLocaleString('pt-BR') ?? '—'}</p>
      </div>
      <ArrowUpRight size={15} className="shrink-0 text-brand-700 dark:text-brand-300" aria-hidden="true" />
    </Link>
  );
}

export function DashboardScreen() {
  const sphere = useOutletContext<CatalogSphere>();
  const activity = useQuery<DashboardActivityView | DashboardMainView, TendersApiError>({
    queryKey: [...tendersQueryKeys.dashboardView(sphere), 'activity'],
    queryFn: ({ signal }) => fetchDashboard(sphere, signal, 'activity'),
    ...tenderForegroundRetry,
  });
  const legacyDashboard = activity.data && 'publications' in activity.data ? activity.data : undefined;
  const dashboard = useQuery<DashboardInsightsView, TendersApiError>({
    queryKey: [...tendersQueryKeys.dashboardView(sphere), 'insights'],
    queryFn: ({ signal }) => fetchDashboard(sphere, signal, 'insights'),
    enabled: !activity.isPending && !legacyDashboard,
    ...tenderForegroundRetry,
  });
  const competitors = useCompetitorSummaries(sphere, !activity.isPending);
  useFirstContentMark(activity.isSuccess || dashboard.isSuccess);
  const expiring = competitors.data?.items.reduce((sum, item) => sum + (item.expiring90Days ?? 0), 0) ?? null;

  const view = legacyDashboard ?? dashboard.data;
  const firstDay = view?.publications.daily[0]?.day;
  const yesterday = view?.publications.daily.at(-1)?.day;
  const editais = (params: Record<string, string>) => '/buscar?' + new URLSearchParams({ sphere, ...params });
  const publications = (from: string, to: string, modality?: number) => editais({
    abertos: '0', descartados: '1', situacao: '1', ordem: 'recentes', publicacaoDe: from, publicacaoAte: to,
    ...(modality ? { modalidade: String(modality) } : {}),
  });

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4 [&>*]:min-w-0">
      <PageHeader title="Início" subtitle="Prazos, buscas e publicações para acompanhar hoje." />
      <section aria-label="Meu trabalho" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label="Prazos nos próximos 7 dias" count={activity.data?.cards.closingIn7Days ?? null} to={'/acompanhamento?prazo=7&sphere=' + sphere} />
        <SummaryTile label="Novos nas minhas buscas" count={view?.cards.newToday ?? null} to={editais({ minhasBuscas: '1' })} />
        <div className="grid min-w-0 gap-2">
          <SummaryTile label="Contratos de concorrentes vencendo em 90 dias" count={expiring} to={'/concorrentes?sphere=' + sphere} />
          {competitors.isError && (
            <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-slate-600 dark:text-slate-300" role="status">
              O indicador não pôde ser atualizado.
              <Button type="button" variant="secondary" size="sm" disabled={competitors.isFetching}
                onClick={() => void competitors.refetch()}>Tentar de novo</Button>
            </div>
          )}
        </div>
      </section>
      <section aria-label="Mercado" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SummaryTile label="Publicados ontem" count={view?.cards.publishedYesterday ?? null} to={yesterday ? publications(yesterday, yesterday) : editais({ abertos: '0' })} />
        <SummaryTile label="Abertos agora" count={view?.cards.openNow ?? null} to={editais({ prazoCurto: '1', descartados: '1' })} />
      </section>
      {activity.isError && !activity.data && (
        <LoadError title="Não foi possível carregar os prazos" message={activity.error.message}
          onRetry={() => void activity.refetch()} retrying={activity.isFetching} />
      )}
      {activity.isRefetchError && (
        <RetainedListNotice message="Não foi possível atualizar os prazos."
          onRetry={() => void activity.refetch()} retrying={activity.isFetching} />
      )}
      {dashboard.isRefetchError && (
        <RetainedListNotice message="Não foi possível atualizar os indicadores."
          onRetry={() => void dashboard.refetch()} retrying={dashboard.isFetching} />
      )}
      {view ? (
        <>
          <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
            <div className="min-w-0 xl:col-span-2"><DashboardPublications view={view} /></div>
            <FunnelCard funnel={view.funnel} />
          </div>
          <DashboardCard title="Publicações por modalidade" subtitle="Últimos 30 dias">
            <CountBars label="Publicações por modalidade" labelSize="stacked" items={[...view.modalities]
              .filter(({ published30Days }) => published30Days > 0)
              .sort((left, right) => right.published30Days - left.published30Days)
              .map((item) => ({
                key: String(item.id), label: item.name, count: item.published30Days,
                to: firstDay && yesterday ? publications(firstDay, yesterday, item.id) : undefined,
              }))} />
          </DashboardCard>
        </>
      ) : dashboard.isLoadingError ? (
        <LoadError title="Não foi possível carregar os indicadores" message={dashboard.error.message}
          onRetry={() => void dashboard.refetch()} retrying={dashboard.isFetching} />
      ) : <LoadingBlock label="Carregando indicadores…" layout="dashboard" />}
      {activity.data && (
        <p className={activity.data.lastRunFailed ? 'flex items-center gap-1 text-xs text-amber-800 dark:text-amber-200' : 'text-xs text-slate-600 dark:text-slate-300'}>
          {activity.data.lastRunFailed && <TriangleAlert size={14} aria-hidden="true" />}
          Última atualização: {activity.data.lastUpdateAt ? formatIsoDateTime(activity.data.lastUpdateAt) : 'aguardando a primeira coleta'}
        </p>
      )}
    </section>
  );
}
