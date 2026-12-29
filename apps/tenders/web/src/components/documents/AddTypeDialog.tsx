import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { normalizeSearchText } from '@ui/utils/text';
import { DOCUMENT_GROUPS, DOCUMENT_GROUP_NAMES, DOCUMENT_PAGE_NAMES, documentGroups, type DocumentGroup } from '../../../../api/src/domains';
import { newDocumentTypeInput, useCreateDocumentType } from '../../hooks/useDocumentTypes';
import type { DocumentTypeGroup, DocumentTypeInfo } from '../../types';
import { likelyGroup, type RequirementRow } from './requirementRows';

/** O tipo desta conta com o mesmo nome, sem ligar para acento nem maiúscula. */
function typeNamed(name: string, types: readonly DocumentTypeInfo[] | undefined) {
  const wanted = normalizeSearchText(name.trim());
  return types?.find((type) => type.page !== 'orcamento' && normalizeSearchText(type.name) === wanted);
}

/** "Adicionar à lista": cria o tipo que o edital pede e a empresa ainda não tem. Os próximos editais já o reconhecem. */
export function AddTypeDialog({ row, types, busy, error, onReady, onChooseExisting, onClose }: {
  row: RequirementRow;
  types: readonly DocumentTypeInfo[] | undefined;
  /** A exigência está sendo ligada ao tipo. */
  busy: boolean;
  error?: string;
  onReady: (type: DocumentTypeInfo) => void;
  /** O documento já está na lista com outro nome. */
  onChooseExisting: () => void;
  onClose: () => void;
}) {
  const create = useCreateDocumentType();
  const [name, setName] = useState(() => (row.suggestedType?.name ?? row.item.label).slice(0, 120));
  const [page, setPage] = useState<DocumentGroup>(row.page);
  const [group, setGroup] = useState<DocumentTypeGroup>(() => likelyGroup(name));
  const existing = typeNamed(name, types);
  const saving = busy || create.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !name.trim() || existing?.archived) return;
    if (existing) onReady(existing);
    else create.mutate(newDocumentTypeInput(name, page, group), { onSuccess: onReady });
  }

  return (
    <Dialog portal open centered size="card" title="Adicionar à lista" description={row.item.label} onClose={onClose}>
      <form className="tenders-controls grid gap-3.5" onSubmit={submit}>
        <p className="text-sm">O documento entra na lista da empresa, e os próximos editais já o reconhecem.</p>
        <Field label="Nome do documento" required>
          <Input required aria-label="Nome do documento" maxLength={120} value={name} data-dialog-autofocus
            onChange={(event) => setName(event.target.value)} />
        </Field>
        {existing ? <p role="status" className="text-sm">
          {existing.archived
            ? <>Esse nome está arquivado. Reative em <Link className="font-medium underline" to="/configuracoes/tipos-documento">Configurações → Tipos de documento</Link>.</>
            : 'Já está na sua lista, em ' + DOCUMENT_PAGE_NAMES[existing.page] + ': vamos usar esse.'}
        </p> : <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field label="Aba">
            <Select aria-label="Aba" value={page} onChange={(event) => setPage(event.target.value as DocumentGroup)}>
              {documentGroups.map((option) => <option key={option} value={option}>{DOCUMENT_PAGE_NAMES[option]}</option>)}
            </Select>
          </Field>
          {page === 'habilitacao' && <Field label="Grupo">
            <Select aria-label="Grupo" value={group} onChange={(event) => setGroup(event.target.value as DocumentTypeGroup)}>
              {DOCUMENT_GROUPS.map((option) => <option key={option} value={option}>{DOCUMENT_GROUP_NAMES[option]}</option>)}
            </Select>
          </Field>}
        </div>}
        {(create.error || error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{create.error?.message ?? error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" className="mr-auto" onClick={onChooseExisting}>Já está na lista com outro nome</Button>
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving || !name.trim() || existing?.archived}>{saving ? 'Adicionando…' : 'Adicionar'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
