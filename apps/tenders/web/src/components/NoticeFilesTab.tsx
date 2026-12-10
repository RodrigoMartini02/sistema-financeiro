import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Info, TriangleAlert } from 'lucide-react';
import { fetchNoticeFiles } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { TendersApiError } from '../services/tendersApiError';
import type { NoticeDetailList, NoticeFile } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { LoadError, LoadingBlock } from './LoadStates';
import { TenderDocumentList } from './TenderDocumentList';

const DETAIL_STALE_MS = 5 * 60 * 1000;

function Notice({ tone, icon, children }: { tone: 'info' | 'warning'; icon: ReactNode; children: ReactNode }) {
  const classes =
    tone === 'warning'
      ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300';
  return <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${classes}`}>{icon}<div>{children}</div></div>;
}

function PncpLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline-offset-2 hover:underline dark:text-brand-300">
      {children}
    </a>
  );
}

/** Avisos da lista: cópia guardada (a fonte falhou) e "há mais do que os mostrados". */
function ListNotes({ list }: { list: NoticeDetailList<NoticeFile> }) {
  return (
    <>
      {list.stale && (
        <Notice tone="warning" icon={<TriangleAlert size={14} className="mt-px shrink-0" aria-hidden="true" />}>
          Não foi possível atualizar agora. Mostrando a cópia guardada em {formatIsoDateTime(list.fetchedAt)}.
        </Notice>
      )}
      {list.hasMore && (
        <Notice tone="info" icon={<Info size={14} className="mt-px shrink-0" aria-hidden="true" />}>
          Há mais arquivos do que os mostrados aqui.{' '}
          {list.pncpLink && <PncpLink href={list.pncpLink}>Ver todos na publicação original</PncpLink>}
        </Notice>
      )}
    </>
  );
}

export function NoticeFilesTab({ noticeId, sourceLink }: { noticeId: number; sourceLink?: string | null }) {
  const files = useQuery<NoticeDetailList<NoticeFile>, TendersApiError>({
    queryKey: tendersQueryKeys.noticeFiles(noticeId),
    queryFn: () => fetchNoticeFiles(noticeId),
    staleTime: DETAIL_STALE_MS,
  });

  if (files.isPending) return <LoadingBlock label="Buscando os arquivos…" />;
  if (files.isError) {
    return <LoadError title="Não foi possível carregar os arquivos" message={files.error.message} onRetry={() => void files.refetch()} retrying={files.isFetching} />;
  }
  const list = files.data;
  return (
    <div className="grid grid-cols-1 gap-3">
      <ListNotes list={list} />
      <TenderDocumentList directLinks files={list.records} path={`/notices/${noticeId}/files`} portalUrl={list.pncpLink ?? sourceLink} />
    </div>
  );
}
