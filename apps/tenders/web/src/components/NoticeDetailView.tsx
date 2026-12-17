import { useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Circle, CircleCheck, FileSearch } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@ui/components/EmptyState';
import { usePreparationProgress } from '../hooks/usePreparationProgress';
import { useNow } from '../hooks/useNow';
import { fetchNotice } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { TendersApiError } from '../services/tendersApiError';
import type { NoticeDetail } from '../types';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';
import { formatCnpj } from '../utils/labels';
import { CnpjLink } from './CnpjLink';
import { CountdownBadge } from './CountdownBadge';
import { TrackAction } from './TrackAction';
import { sentenceText } from '../utils/sentenceText';
import { LoadError, LoadingBlock } from './LoadStates';
import { NoticeBadges } from './NoticeBadges';
import { NoticeFilesTab } from './NoticeFilesTab';
import { NoticeTrackingTab } from './NoticeTrackingTab';
import { TabPanel, Tabs } from './Tabs';

// Detalhe do edital (escopo, seção 9.4): no painel lateral de Editais e na
// rota própria /editais/:id.

const TABS = [
  { id: 'arquivos', label: 'Arquivos' },
  { id: 'acompanhamento', label: 'Acompanhamento' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function InfoItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-800 dark:text-slate-100">{children}</dd>
    </div>
  );
}

function NoticeTimeline({ notice }: { notice: NoticeDetail }) {
  const now = useNow().getTime();
  const steps = [
    { key: 'published', label: 'Publicação', at: notice.publishedAt },
    { key: 'opens', label: 'Abertura das propostas', at: notice.proposalOpensAt },
    { key: 'closes', label: 'Encerramento', at: notice.proposalClosesAt },
  ];
  const nextIndex = steps.findIndex((step) => step.at !== null && new Date(step.at).getTime() > now);
  return (
    <ol aria-label="Datas do edital" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {steps.map((step, index) => {
        const done = step.at !== null && new Date(step.at).getTime() <= now;
        const next = index === nextIndex;
        return (
          <li
            key={step.key}
            aria-current={next ? 'step' : undefined}
            className={`rounded-xl border px-3 py-2 ${
              next ? 'border-brand-300 bg-brand-50 dark:border-brand-500/40 dark:bg-brand-500/10' : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {done ? <CircleCheck size={12} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
              {step.label}
            </p>
            <p className="mt-0.5 text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-100">{formatIsoDateTime(step.at)}</p>
            {next && (
              <div className="mt-1">
                {step.key === 'closes' ? (
                  <CountdownBadge closesAt={step.at} />
                ) : (
                  <span className="text-xs font-semibold text-brand-700 dark:text-brand-300">Próxima etapa</span>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function NoticeDetailContent({ notice }: { notice: NoticeDetail }) {
  const preparationFor = usePreparationProgress(notice.tracking?.status === 'PARTICIPAR' ? [notice.id] : []);
  const [tab, setTab] = useState<TabId>('arquivos');
  const idPrefix = useId();
  const city = [notice.cityName, notice.state].filter(Boolean).join('/');
  const purchase = notice.purchaseNumber ? `${notice.purchaseNumber}${notice.purchaseYear ? `/${notice.purchaseYear}` : ''}` : null;

  return (
    <article className="grid grid-cols-1 gap-5">
      <header className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TrackAction notice={notice} />
          <Link to={'/clientes?edital='+notice.id} className="rounded-md border border-brand-600 px-3 py-2 text-sm text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-slate-800">Vincular cliente</Link>
          {notice.tracking?.status === 'PARTICIPAR' && (
            <Link to={'/editais/'+notice.id+'/preparacao'}
              className="rounded-md border border-brand-600 px-3 py-2 text-sm text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-slate-800">
              {preparationFor(notice.id)}
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <NoticeBadges notice={notice} />
          <CountdownBadge closesAt={notice.proposalClosesAt} />
        </div>
        <h2 className="text-base font-semibold leading-snug text-slate-900 dark:text-slate-100 sm:text-lg">{sentenceText(notice.procurementObject)}</h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          <InfoItem label="Órgão">
            {notice.agencyName ? <CnpjLink cnpj={notice.agencyCnpj}>{notice.agencyName}</CnpjLink> : 'Não informado'}
            {notice.agencyCnpj && <span className="block text-xs text-slate-500 dark:text-slate-400">CNPJ {formatCnpj(notice.agencyCnpj)}</span>}
          </InfoItem>
          {notice.unitName && notice.unitName !== notice.agencyName && <InfoItem label="Unidade">{notice.unitName}</InfoItem>}
          <InfoItem label="Município/UF">{city || 'Não informado'}</InfoItem>
          <InfoItem label="Número da compra">{purchase ?? 'Não informado'}</InfoItem>
          <InfoItem label="Processo">{notice.processNumber ?? 'Não informado'}</InfoItem>
          {notice.pncpControlNumber && <InfoItem label="Número de controle">{notice.pncpControlNumber}</InfoItem>}
          {notice.sourceDate && !notice.publishedAt && <InfoItem label="Data na fonte oficial">{formatIsoDate(notice.sourceDate)}</InfoItem>}
        </dl>
      </header>

      <NoticeTimeline notice={notice} />

      <div>
        <Tabs tabs={TABS} active={tab} onChange={setTab} label="Partes do edital" idPrefix={idPrefix} />
        <TabPanel idPrefix={idPrefix} tabId={tab}>
          {tab === 'arquivos' && <NoticeFilesTab noticeId={notice.id} sourceLink={notice.sourceSystemLink} />}
          {tab === 'acompanhamento' && <NoticeTrackingTab notice={notice} />}
        </TabPanel>
      </div>
    </article>
  );
}

/** Edital pela API, com carregando, não encontrado e erro. */
export function NoticeDetailView({ noticeId }: { noticeId: number; }) {
  const detail = useQuery<NoticeDetail, TendersApiError>({
    queryKey: tendersQueryKeys.notice(noticeId),
    queryFn: () => fetchNotice(noticeId),
  });

  if (detail.isPending) return <LoadingBlock label="Abrindo o edital…" />;
  if (detail.isError) {
    if (detail.error.status === 404) {
      return (
        <EmptyState
          icon={FileSearch}
          title="Edital não encontrado."
          description="Ele pode ter saído da base (editais encerrados há mais de 12 meses ou sem prazo de proposta)."
          action={
            <Link to="/buscar" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
              Ir para Editais
            </Link>
          }
        />
      );
    }
    return <LoadError title="Não foi possível abrir o edital" message={detail.error.message} onRetry={() => void detail.refetch()} retrying={detail.isFetching} />;
  }
  return <NoticeDetailContent notice={detail.data} />;
}
