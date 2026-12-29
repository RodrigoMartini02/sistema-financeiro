import { useQuery } from '@tanstack/react-query';
import { Dialog } from '@ui/components/dialog';
import { useDocumentWriteAccess } from '../../hooks/useDocumentWriteAccess';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useVaultPeople } from '../../hooks/useVault';
import { tendersQueryKeys } from '../../services/queryKeys';
import { tendersSummaryRequest } from '../../services/tendersApi';
import { tenderForegroundRetry, type TendersApiError } from '../../services/tendersApiError';
import type { VaultDocument } from '../../types';
import { DocumentFormDialog, type DocumentFormTarget } from '../DocumentFormDialog';
import { LoadError, LoadingBlock } from '../LoadStates';

/** O formulário de documento aberto a partir de uma exigência, com o que ele precisa carregar antes. */
export function AttachDocument({ account, target, storageAvailable, onSaved, onClose }: {
  account: number;
  target: DocumentFormTarget;
  storageAvailable: boolean;
  onSaved: (document: VaultDocument) => void;
  onClose: () => void;
}) {
  const { canWrite } = useDocumentWriteAccess();
  const lists = useDomainLists();
  const people = useVaultPeople(true);
  const form = useQuery<{ accountingYears: number[] }, TendersApiError>({
    queryKey: [...tendersQueryKeys.vault, 'document-form', account],
    ...tenderForegroundRetry,
    queryFn: ({ signal }) => tendersSummaryRequest('/vault/document-form', signal),
  });
  const failed = [lists, people, form].find((query) => query.isError && !query.data);

  if (failed || !lists.data || !people.data || !form.data) {
    return (
      <Dialog portal open centered title="Anexar documento" onClose={onClose}>
        {failed ? <LoadError message={failed.error?.message ?? ''} retrying={failed.isFetching} onRetry={() => void failed.refetch()} />
          : <LoadingBlock label="Carregando dados do formulário…" />}
      </Dialog>
    );
  }
  return <DocumentFormDialog target={target} types={lists.data.documentTypes} storageAvailable={storageAvailable}
    people={people.data.items.filter(({ id }) => canWrite(id))} accountingYears={form.data.accountingYears}
    onSaved={onSaved} onClose={onClose} />;
}
