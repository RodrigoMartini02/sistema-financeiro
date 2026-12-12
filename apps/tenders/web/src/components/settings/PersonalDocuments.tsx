import { FilePlus2, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { KebabMenu } from '@ui/components/KebabMenu';
import { formatCpf } from '@ui/utils/brazilDocuments';
import type { DocumentTypeInfo, VaultDocument, VaultPerson } from '../../types';
import { buildDocumentEntries, personRolesText } from '../../utils/vault';
import { DocumentRow, type DocumentActions } from '../DocumentCard';

interface PersonalDocumentsProps {
  person: VaultPerson;
  documents: VaultDocument[];
  types: readonly DocumentTypeInfo[] | undefined;
  roles: ReadonlyArray<{ id: string; name: string }> | undefined;
  actions: DocumentActions;
  onAdd: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

export function PersonalDocuments({ person, documents, types, roles, actions, onAdd, onEdit, onRemove }: PersonalDocumentsProps) {
  const entries = buildDocumentEntries(documents, types);
  const details = [personRolesText(person.roles, roles), person.jobTitle, 'CPF ' + formatCpf(person.cpf), person.email, person.phone]
    .filter(Boolean).join(' · ');

  return (
    <div className="grid min-w-0 gap-2 border-t border-slate-100 pt-2 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">Documentos pessoais</p>
          <p className="break-words text-xs text-slate-500 dark:text-slate-400">{details}</p>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="secondary" size="sm" onClick={onAdd} disabled={!actions.storageAvailable}
            icon={<FilePlus2 size={14} aria-hidden="true" />}>Anexar documento</Button>
          <KebabMenu actions={[
            { key: 'edit', label: 'Editar ficha de documentos', icon: <Pencil size={15} />, onClick: onEdit },
            { key: 'remove', label: 'Excluir ficha de documentos', icon: <Trash2 size={15} />, onClick: onRemove, tone: 'danger' },
          ]} />
        </div>
      </div>
      {entries.length === 0 && <p className="text-xs text-slate-500 dark:text-slate-400">Nenhum documento pessoal anexado.</p>}
      {entries.map(({ document, history }) => (
        <div key={document.id} className="grid gap-1.5">
          <DocumentRow document={document} types={types} actions={actions} showTypeName />
          {history.map((previous) => (
            <DocumentRow key={previous.id} document={previous} types={types} actions={actions} showTypeName previous />
          ))}
        </div>
      ))}
    </div>
  );
}
