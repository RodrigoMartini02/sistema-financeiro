import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useVaultDocumentActions } from '../../hooks/useVaultDocumentActions';
import { useVaultDocuments } from '../../hooks/useVault';
import type { VaultPerson } from '../../types';
import { buildDocumentEntries, documentsOfPerson, personRolesText } from '../../utils/vault';
import { DocumentRow } from '../DocumentCard';
import { DocumentFormDialog, type DocumentFormTarget } from '../DocumentFormDialog';
import { LoadError, LoadingBlock } from '../LoadStates';
import { UserAvatar } from './UserAvatar';

export function ProfilePersonDocumentsDialog({ person, onClose }: { person: VaultPerson; onClose: () => void }) {
  const documents = useVaultDocuments();
  const lists = useDomainLists();
  const [form, setForm] = useState<DocumentFormTarget | null>(null);
  const types = lists.data?.documentTypes;
  const storageAvailable = documents.data?.storageAvailable === true;
  const { actions, error, preview } = useVaultDocumentActions({
    types, storageAvailable, onEdit: (document) => setForm({ mode: 'edit', document }),
  });
  const entries = buildDocumentEntries(documentsOfPerson(documents.data?.items, person.id), types);

  return <>
    <Dialog portal open title="Documentos pessoais" onClose={onClose} size="card">
      <div className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <UserAvatar name={person.name} photoUrl={null} />
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{person.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{personRolesText(person.roles, lists.data?.personRoles)}</p>
            </div>
          </div>
          <Button type="button" variant="secondary" size="sm" disabled={!storageAvailable || !types}
            icon={<FilePlus2 size={15} aria-hidden="true" />}
            onClick={() => setForm({ mode: 'create', owner: 'PESSOA', personId: person.id })}>Anexar</Button>
        </div>
        {documents.isPending && <LoadingBlock label="Carregando os documentos…" />}
        {documents.isError && <LoadError message={documents.error.message} retrying={documents.isFetching}
          onRetry={() => void documents.refetch()} />}
        {lists.isError && <LoadError message={lists.error.message} retrying={lists.isFetching} onRetry={() => void lists.refetch()} />}
        {documents.data && !storageAvailable && <InfoBanner variant="warn">Os arquivos estão indisponíveis agora.</InfoBanner>}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {documents.data && entries.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum arquivo anexado.</p>}
        {entries.map(({ document, history }) => (
          <div key={document.id} className="grid gap-1.5">
            <DocumentRow document={document} types={types} actions={actions} showTypeName />
            {history.map((previous) => <DocumentRow key={previous.id} document={previous} types={types} actions={actions} showTypeName previous />)}
          </div>
        ))}
      </div>
    </Dialog>
    <DocumentFormDialog target={form} people={[person]} types={types} storageAvailable={storageAvailable}
      onClose={() => setForm(null)} />
    {preview}
  </>;
}
