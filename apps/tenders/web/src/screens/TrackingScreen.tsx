import { usePreparationProgress } from '../hooks/usePreparationProgress';
import { LegacyProposals } from '../components/LegacyProposals';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { LoadError, LoadingBlock, RetainedListNotice, useFirstContentMark } from '../components/LoadStates';
import { TrackingBoard } from '../components/TrackingBoard';
import { Drawer } from '@ui/components/drawer';
import { ListScrollArea, ListView } from '../components/ListView';
import { NoticeDetailView } from '../components/NoticeDetailView';
import { PageHeader } from '../components/PageHeader';
import { TrackAction } from '../components/TrackAction';
import { useNoticeTrackingMove } from '../hooks/useNoticeTrackingMove';
import { useNow } from '../hooks/useNow';
import { fetchTrackingBoard } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getUser } from '../services/session';
import { useTenderAccountKey } from '../hooks/useTenderAccess';
import { TRACKING_STATUSES, type NoticeListItem, type TrackingStatus } from '../types';
import { buildBoardColumns } from '../utils/trackingBoard';
import type { CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDateTime, getBrasiliaTodayIso } from '../utils/dates';
import { formatMoneyValue } from '../utils/money';
import { sentenceText } from '../utils/sentenceText';
import { TRACKING_PAGE_TITLE } from '../utils/navigation';

// Acompanhamento (escopo, seção 9.4): o quadro da conta, com os editais em
// Analisar, Vou participar e Descartado, inclusive os já encerrados.

export function TrackingScreen() {
  const sphere = useOutletContext<CatalogSphere>();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const id = Number(params.get('edital')) || null;
  const byDeadline = params.get('prazo') === '7';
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
  const accountKey = useTenderAccountKey();
  const tracking = useQuery({
    queryKey: tendersQueryKeys.trackingBoard(accountKey, getUser()?.id ?? null, sphere, byDeadline ? getBrasiliaTodayIso() : null),
    queryFn: ({ signal }) => fetchTrackingBoard(sphere, byDeadline, signal),
    networkMode: 'always',
    retry: false,
  });
  useFirstContentMark(tracking.data !== undefined);
  const { pendingMoves, movingIds, move, moveError, announcement } = useNoticeTrackingMove();
  const fetched = Object.fromEntries(tracking.data?.map(({ status, items }) => [status, items]) ?? []);
  const columns = buildBoardColumns(fetched, pendingMoves, now);
  const totals = Object.fromEntries(TRACKING_STATUSES.map((status) => [
    status, tracking.data?.find((column) => column.status === status)?.total ?? null,
  ])) as Record<TrackingStatus, number | null>;
  const allNotices = TRACKING_STATUSES.flatMap((status) => columns[status]);
  const resultKey = `${accountKey}:${sphere}:${byDeadline}`;
  const participating = new Set(columns.PARTICIPAR.map((notice) => notice.id));
  const preparationFor = usePreparationProgress([...participating]);
  const board = <TrackingBoard columns={columns} preparationFor={preparationFor} totals={totals} movingIds={movingIds} onMove={move}
    detailLink={detailLink} detailState={detailState} empty={allNotices.length === 0} />;

  let content;
  if (tracking.isPending) {
    content = <LoadingBlock label="Carregando o acompanhamento…" />;
  } else if (tracking.isError && !tracking.data) {
    content = (
      <LoadError
        title="Não foi possível carregar o acompanhamento"
        message={tracking.error.message}
        onRetry={() => void tracking.refetch()}
        retrying={tracking.isFetching}
      />
    );
  } else if (allNotices.length === 0) {
    content = <ListScrollArea label={TRACKING_PAGE_TITLE} resetKey={resultKey}>{board}</ListScrollArea>;
  } else {
    content = <ListView screen="pipeline" cardLabel="Kanban" label={TRACKING_PAGE_TITLE} items={allNotices} getKey={(notice) => notice.id}
      scrollRows resetKey={resultKey}
      rowAction={{ label: (notice) => sentenceText(notice.procurementObject), run: (notice) => navigate(detailLink(notice.id), { state: detailState }) }}
      columns={[
        { key: 'object', label: 'Edital', render: (notice: NoticeListItem) => <span>{sentenceText(notice.procurementObject)}</span> },
        { key: 'agency', label: 'Órgão / UF', render: (notice) => [notice.agencyName, notice.state].filter(Boolean).join(' · ') },
        { key: 'deadline', label: 'Prazo', render: (notice) => formatIsoDateTime(notice.proposalClosesAt) },
        { key: 'value', label: 'Valor', render: (notice) => formatMoneyValue(notice.estimatedTotalValue) },
        { key: 'status', label: 'Etapa', render: (notice) => (
          <div className="grid gap-1">
            <TrackAction notice={notice} />
            {participating.has(notice.id) && (
              <Link className="text-xs font-semibold text-teal-700 dark:text-teal-300"
                onClick={(event) => event.stopPropagation()} to={'/editais/' + notice.id + '/preparacao'}>
                {preparationFor(notice.id)}
              </Link>
            )}
          </div>
        ) },
      ]}
      cards={board} />;
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
      <PageHeader title={TRACKING_PAGE_TITLE} subtitle={byDeadline ? 'Editais com prazo nos próximos 7 dias.' : 'Organize os editais acompanhados e a próxima etapa da equipe.'}
        action={<div className="flex flex-wrap gap-2"><LegacyProposals/>{byDeadline && <Link to="/acompanhamento" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">Ver todos os prazos</Link>}</div>} />
      {moveError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {moveError}
        </p>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {tracking.isRefetchError && (
        <RetainedListNotice message="Não foi possível atualizar os editais acompanhados."
          onRetry={() => void tracking.refetch()} retrying={tracking.isFetching} />
      )}
      {content}
      <Drawer open={id !== null} title="Detalhe do edital" onClose={closeDetail}>
        {id !== null && <NoticeDetailView noticeId={id} key={id} />}
      </Drawer>
    </section>
  );
}
