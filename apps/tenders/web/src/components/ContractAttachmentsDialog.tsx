import { useId, useLayoutEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { fetchContractFiles } from '../services/contractsService';
import { tendersQueryKeys } from '../services/queryKeys';
import { LoadError, LoadingBlock } from './LoadStates';
import { NoticeFilesTab } from './NoticeFilesTab';
import { OfficialPortalLink, TenderDocumentList } from './TenderDocumentList';

export type ContractAttachmentSource = { portalUrl: string | null | undefined } & (
  { kind: 'notice'; noticeId: number } | { kind: 'contract'; path: string } | { kind: 'portal' }
);

function ContractFiles({ path, portalUrl }: { path: string; portalUrl: string | null | undefined }) {
  const files = useQuery({
    queryKey: tendersQueryKeys.contractFiles(path),
    queryFn: () => fetchContractFiles(path),
    staleTime: 5 * 60_000,
  });
  if (files.isPending) return <LoadingBlock label="Buscando os arquivos…" />;
  if (files.isError) {
    return (
      <div className="grid gap-2">
        <LoadError title="Não foi possível carregar os arquivos" message={files.error.message}
          onRetry={() => void files.refetch()} retrying={files.isFetching} />
        <OfficialPortalLink href={portalUrl} />
      </div>
    );
  }
  return <TenderDocumentList files={files.data} path={path} portalUrl={portalUrl} />;
}

export function ContractAttachmentsDialog({ title, source, onClose }: {
  title: string;
  source: ContractAttachmentSource;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    // The native modal sits above the drawer, keeps focus inside and restores it on close.
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-3 dark:border-slate-700 sm:px-5">
          <h2 id={titleId} className="min-w-0 break-words text-base font-semibold">Anexos · {title}</h2>
          <button type="button" aria-label="Fechar anexos" onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:bg-slate-700 dark:text-slate-100">
            <X size={14} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-4 py-3 sm:px-5">
          {source.kind === 'notice' && <NoticeFilesTab noticeId={source.noticeId} sourceLink={source.portalUrl} />}
          {source.kind === 'contract' && <ContractFiles path={source.path} portalUrl={source.portalUrl} />}
          {source.kind === 'portal' && <div className="grid gap-1 text-sm text-slate-600 dark:text-slate-300">
            <p>A fonte não forneceu uma referência para os anexos deste registro.</p>
            <OfficialPortalLink href={source.portalUrl} />
          </div>}
        </div>
      </div>
    </dialog>
  );
}
