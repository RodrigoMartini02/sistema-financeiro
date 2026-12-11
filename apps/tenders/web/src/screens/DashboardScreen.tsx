import { useQuery } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { InfoBanner } from '@ui/components/InfoBanner';
import { TriangleAlert } from 'lucide-react';
import { FunnelCard } from '../components/DashboardBarCards';
import { DashboardCard } from '../components/DashboardCard';
import { DashboardPublications } from '../components/DashboardPublications';
import { CountBars } from '../components/CountBars';
import { LoadError, LoadingBlock, useFirstContentMark } from '../components/LoadStates';
import { PageHeader } from '../components/PageHeader';
import { useCompetitorSummaries } from '../hooks/useCompetitors';
import { fetchDashboard } from '../services/overviewService';
import { tendersQueryKeys } from '../services/queryKeys';
import { tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import type { DashboardActivityView, DashboardInsightsView, DashboardMainView } from '../types';
import type { CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDateTime } from '../utils/dates';

function SummaryTile({ label, count }: { label: string; count: number | null }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums text-slate-950 dark:text-white">{count?.toLocaleString('pt-BR') ?? '—'}</p>
    </div>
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

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4 [&>*]:min-w-0">
      <PageHeader title="Início" subtitle="Prazos, buscas e publicações para acompanhar hoje." />
      <section aria-label="Meu trabalho" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryTile label="Prazos nos próximos 7 dias" count={activity.data?.cards.closingIn7Days ?? null} />
        <SummaryTile label="Novos nas minhas buscas" count={view?.cards.newToday ?? null} />
        <div className="grid min-w-0 gap-2">
          <SummaryTile label="Contratos de concorrentes vencendo em 90 dias" count={expiring} />
          {competitors.isError && (
            <p className="px-1 text-xs text-slate-600 dark:text-slate-300" role="status">
              {competitors.data ? 'Não foi possível atualizar o indicador.' : 'Não foi possível carregar o indicador.'}
            </p>
          )}
        </div>
      </section>
      {activity.isError && !activity.data && (
        <LoadError title="Não foi possível carregar os prazos" message={activity.error.message} />
      )}
      {activity.isRefetchError && (
        <div role="status">
          <InfoBanner variant="warn">Não foi possível atualizar os prazos.</InfoBanner>
        </div>
      )}
      <section aria-label="Mercado" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SummaryTile label="Publicados ontem" count={view?.cards.publishedYesterday ?? null} />
        <SummaryTile label="Abertos agora" count={view?.cards.openNow ?? null} />
      </section>
      {dashboard.isRefetchError && (
        <div role="status">
          <InfoBanner variant="warn">Não foi possível atualizar os indicadores.</InfoBanner>
        </div>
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
              }))} />
          </DashboardCard>
        </>
      ) : dashboard.isLoadingError ? (
        <LoadError title="Não foi possível carregar os indicadores" message={dashboard.error.message} />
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
