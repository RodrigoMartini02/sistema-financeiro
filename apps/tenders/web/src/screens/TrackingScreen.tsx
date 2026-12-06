import { useQueries } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { useTelaDesktop } from '@ui/hooks/useTelaDesktop';
import { EmptyState } from '@ui/components/EmptyState';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { TrackingBoard } from '../components/TrackingBoard';
import { DetailDrawer } from '../components/DetailDrawer';
import { ListView } from '../components/ListView';
import { NoticeDetailView } from '../components/NoticeDetailView';
import { PageHeader } from '../components/PageHeader';
import { TrackAction } from '../components/TrackAction';
import { useNoticeTrackingMove } from '../hooks/useNoticeTrackingMove';
import { useNow } from '../hooks/useNow';
import { fetchNotices } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { TRACKING_STATUSES, type NoticeListItem, type TrackingStatus } from '../types';
import { buildBoardColumns, trackingColumnQuery } from '../utils/trackingBoard';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDateTime } from '../utils/dates';
import { formatMoneyValue } from '../utils/money';
import { sentenceText } from '../utils/sentenceText';
import { getLocalTodayIso } from '@ui/utils/date';
import { addDaysToIsoDate } from '../utils/dates';

// Acompanhamento (escopo, seção 9.4): o quadro da conta, com os editais em
// Analisar, Vou participar e Descartado, inclusive os já encerrados.

export function TrackingScreen() {
  const sphere = useOutletContext<CatalogSphere>();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const id = Number(params.get('edital')) || null;
  const byDeadline = params.get('prazo') === '7';
  const deadlineDays = byDeadline ? getLocalTodayIso() : null;
  const detailState = { pipelineDrawer: true };
  const detailLink = (noticeId: number) => {
    const next = new URLSearchParams(params);
    next.set('edital', String(noticeId));
    return { search: `?${next}` };
  };
  const closeDetail = () => {
    if (location.state?.pipelineDrawer) navigate(-1);
    else {
      const next = new URLSearchParams(params);
      next.delete('edital');
      setParams(next, { replace: true });
    }
  };
  const now = useNow();
  const isDesktop = useTelaDesktop();
  const columnQueries = useQueries({
    queries: TRACKING_STATUSES.map((status) => {
      const query = new URLSearchParams(queryWithCatalogSphere(trackingColumnQuery(status), sphere));
      const activeStage = status !== 'PARTICIPEI' && status !== 'DESCARTADO';
      if (deadlineDays) {
        query.set('openOnly', 'true');
        query.set('closingFrom', deadlineDays);
        query.set('closingTo', addDaysToIsoDate(deadlineDays, 6));
      }
      const apiQuery = query.toString();
      return { queryKey: tendersQueryKeys.noticeSearch(apiQuery), queryFn: () => fetchNotices(apiQuery), enabled: !byDeadline || activeStage };
    }),
  });
  const { pendingMoves, movingIds, move, moveError, announcement } = useNoticeTrackingMove();

  const fetched = Object.fromEntries(TRACKING_STATUSES.map((status, index) => [status, columnQueries[index]?.data?.items]));
  const columns = buildBoardColumns(fetched, pendingMoves, now);
  const totals = Object.fromEntries(TRACKING_STATUSES.map((status, index) => [status, columnQueries[index]?.data?.total ?? null])) as Record<TrackingStatus, number | null>;
  const allNotices = TRACKING_STATUSES.flatMap((status) => columns[status]);
  const failed = columnQueries.find((query) => query.isError);

  let content;
  if (columnQueries.some((query) => query.isPending && query.fetchStatus !== 'idle')) {
    content = <LoadingBlock label="Carregando o acompanhamento…" />;
  } else if (failed) {
    content = (
      <LoadError
        title="Não foi possível carregar o acompanhamento"
        message={failed.error?.message ?? 'Tente de novo em instantes.'}
        onRetry={() => columnQueries.forEach((query) => void query.refetch())}
        retrying={columnQueries.some((query) => query.isFetching)}
      />
    );
  } else if (allNotices.length === 0) {
    content = (
      <EmptyState
        icon={ClipboardList}
        title="Nenhum edital acompanhado ainda."
        description="Em Editais, marque Analisar, Vou participar ou Descartar num edital para ele aparecer aqui."
        action={
          <Link to="/buscar" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
            Buscar editais
          </Link>
        }
      />
    );
  } else {
    content = <ListView screen="pipeline" cardLabel="Kanban" label="Pipeline" items={allNotices} getKey={(notice) => notice.id}
      columns={[
        { key: 'object', label: 'Edital', render: (notice: NoticeListItem) => <Link to={detailLink(notice.id)} state={detailState} className="font-semibold hover:underline">{sentenceText(notice.procurementObject)}</Link> },
        { key: 'agency', label: 'Órgão / UF', render: (notice) => [notice.agencyName, notice.state].filter(Boolean).join(' · ') },
        { key: 'deadline', label: 'Prazo', render: (notice) => formatIsoDateTime(notice.proposalClosesAt) },
        { key: 'value', label: 'Valor', render: (notice) => formatMoneyValue(notice.estimatedTotalValue) },
        { key: 'status', label: 'Etapa', render: (notice) => <TrackAction notice={notice} /> },
      ]}
      cards={<TrackingBoard columns={columns} totals={totals} movingIds={movingIds} onMove={move} detailLink={detailLink} detailState={detailState} />} />;
  }

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4">
      <PageHeader title="Pipeline" subtitle={byDeadline ? 'Editais com prazo nos próximos 7 dias.' : 'Organize os editais acompanhados e a próxima etapa da equipe.'}
        action={byDeadline && <Link to="/acompanhamento" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todos os prazos</Link>} />
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Editais acompanhados pela conta. {isDesktop ? 'Arraste um card para mudar o status, ou use “Mover para…”.' : 'Use “Mover para…” para mudar o status.'}
      </p>
      {moveError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {moveError}
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {content}
      <DetailDrawer id={id} ids={allNotices.map((notice) => notice.id)} title="Detalhe do edital"
        onClose={closeDetail} onStep={(next) => navigate(detailLink(next), { replace: true, state: location.state })} pageFor={(next) => `/editais/${next}`}>
        {id !== null && <NoticeDetailView noticeId={id} key={id} inDrawer />}
      </DetailDrawer>
    </section>
  );
}
