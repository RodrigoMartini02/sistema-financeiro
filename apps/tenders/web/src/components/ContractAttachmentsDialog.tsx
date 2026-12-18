import { useQuery } from '@tanstack/react-query';
import { Dialog } from '@ui/components/dialog';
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
    staleTime: 0,
    refetchOnMount: 'always',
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
  return (
    <Dialog portal open centered onClose={onClose} title={`Anexos · ${title}`} size="card">
          {source.kind === 'notice' && <NoticeFilesTab noticeId={source.noticeId} sourceLink={source.portalUrl} />}
          {source.kind === 'contract' && <ContractFiles path={source.path} portalUrl={source.portalUrl} />}
          {source.kind === 'portal' && <div className="grid gap-1 text-sm text-slate-600 dark:text-slate-300">
            <p>A fonte não forneceu uma referência para os anexos deste registro.</p>
            <OfficialPortalLink href={source.portalUrl} />
          </div>}
    </Dialog>
  );
}
