import { useState, type FormEvent } from 'react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select, Textarea } from '@ui/components/form';
import { DOCUMENT_PAGE_NAMES, documentGroups, findDocumentType, isAccountingDocument, type DocumentGroup } from '../../../api/src/domains';
import type { DocumentTypeInfo } from '../types';
import { attachableTypes, compareDocumentTypes } from '../utils/vault';
import { changedFields, formFields, type FormFields, type RequirementRow } from './documents/requirementRows';

const numberOrNull = (value: string) => Number(value) || null;

/** Inclui ou corrige uma exigência do edital. Só mostra os campos que servem ao tipo escolhido. */
export function RequirementDialog({ row, page, types, busy, error, onSave, onClose }: {
  row?: RequirementRow;
  /** A aba aberta, onde a exigência nova entra. */
  page: DocumentGroup;
  types: readonly DocumentTypeInfo[] | undefined;
  busy: boolean;
  error?: string;
  /** Na correção, só o que mudou; na inclusão, o que foi preenchido. */
  onSave: (fields: Partial<FormFields> & Pick<FormFields, 'label'>) => void;
  onClose: () => void;
}) {
  const [initial] = useState(() => formFields(row, page));
  const [fields, setFields] = useState(initial);
  const set = <Name extends keyof FormFields>(name: Name, value: FormFields[Name]) =>
    setFields((current) => ({ ...current, [name]: value }));

  const type = findDocumentType(types, fields.type);
  const shownPage = type && type.page !== 'orcamento' ? type.page : fields.page;
  const options = attachableTypes(types).sort(compareDocumentTypes);
  const missingLabel = row?.item.source && !initial.type ? 'Não está na sua lista' : 'Nenhum, só conferir';

  function submit(event: FormEvent) {
    event.preventDefault();
    const changed = changedFields(initial, { ...fields, label: fields.label.trim() });
    if (row && !Object.keys(changed).length) {
      onClose();
      return;
    }
    onSave(row ? changed as Partial<FormFields> & Pick<FormFields, 'label'> : { ...changed, label: fields.label.trim(), page: fields.page });
  }

  return (
    <Dialog portal open centered size="lg" title={row ? 'Editar exigência' : 'Incluir exigência'} onClose={onClose}>
      <form className="tenders-controls grid items-start gap-3.5 sm:grid-cols-2" onSubmit={submit}>
        <div className="sm:col-span-2">
          <Field label="O que o edital exige" required>
            <Input required aria-label="O que o edital exige" maxLength={280} value={fields.label} data-dialog-autofocus
              onChange={(event) => set('label', event.target.value)} />
          </Field>
        </div>
        <Field label="Tipo de documento" hint="É o tipo que diz qual arquivo da empresa atende.">
          <Select aria-label="Tipo de documento" value={fields.type ?? ''} onChange={(event) => set('type', event.target.value || null)}>
            <option value="">{missingLabel}</option>
            {type?.archived && <option value={type.id}>{type.name} (arquivado)</option>}
            {documentGroups.map((group) => (
              <optgroup key={group} label={DOCUMENT_PAGE_NAMES[group]}>
                {options.filter((option) => option.page === group).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Field label="Aba" hint={type ? 'Segue o tipo de documento.' : undefined}>
          <Select aria-label="Aba" value={shownPage} disabled={!!type} onChange={(event) => set('page', event.target.value as DocumentGroup)}>
            {documentGroups.map((group) => <option key={group} value={group}>{DOCUMENT_PAGE_NAMES[group]}</option>)}
          </Select>
        </Field>
        <Field label="Item do edital">
          <Input aria-label="Item do edital" maxLength={280} placeholder="Ex.: 9.1.2 b" value={fields.reference}
            onChange={(event) => set('reference', event.target.value)} />
        </Field>
        {shownPage === 'habilitacao' && <Field label="Emitido há no máximo (dias)">
          <Input aria-label="Emitido há no máximo (dias)" type="number" min={1} max={3650} value={fields.maxAgeDays ?? ''}
            onChange={(event) => set('maxAgeDays', numberOrNull(event.target.value))} />
        </Field>}
        {isAccountingDocument(type) && <Field label="Quantos exercícios">
          <Input aria-label="Quantos exercícios" type="number" min={1} max={10} value={fields.fiscalYears ?? ''}
            onChange={(event) => set('fiscalYears', numberOrNull(event.target.value))} />
        </Field>}
        {shownPage === 'declaracoes' && <>
          <Field label="Como se entrega">
            <Select aria-label="Como se entrega" value={fields.channel} onChange={(event) => set('channel', event.target.value as FormFields['channel'])}>
              <option value="file">Arquivo</option>
              <option value="portal">Marcada no portal da licitação</option>
            </Select>
          </Field>
          <Field label="Modelo do edital">
            <Input aria-label="Modelo do edital" maxLength={180} placeholder="Ex.: Anexo IV" value={fields.officialModel}
              onChange={(event) => set('officialModel', event.target.value)} />
          </Field>
        </>}
        <div className="sm:col-span-2">
          <Field label="Condição">
            <Textarea aria-label="Condição" rows={2} maxLength={450} value={fields.condition}
              onChange={(event) => set('condition', event.target.value)} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Suas observações">
            <Textarea aria-label="Suas observações" rows={2} maxLength={2000} value={fields.notes}
              onChange={(event) => set('notes', event.target.value)} />
          </Field>
        </div>
        {error && <p role="alert" className="text-sm text-red-700 sm:col-span-2 dark:text-red-300">{error}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
