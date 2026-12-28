import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { DOCUMENT_GROUPS, DOCUMENT_GROUP_NAMES, DOCUMENT_PAGES, DOCUMENT_PAGE_NAMES, documentGroups } from '../../../../api/src/domains';
import { useDomainLists } from '../../hooks/useDomainLists';
import { newDocumentTypeInput, useArchiveDocumentType, useCreateDocumentType, useUpdateDocumentType } from '../../hooks/useDocumentTypes';
import type { DocumentTypeInput } from '../../services/documentTypesService';
import type { DocumentPage, DocumentTypeGroup, DocumentTypeInfo } from '../../types';
import { compareDocumentTypes } from '../../utils/vault';
import { DocumentIconButton } from '../DocumentIconButton';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';
import { Pill } from '../Pill';

const PAGE_HINTS: Record<DocumentPage, string> = {
  proposta: 'Aba Proposta de preço em Documentos.',
  habilitacao: 'Aba Documentos de habilitação: certidões, registros, contrato social, balanços, atestados e documentos de pessoas.',
  declaracoes: 'Aba Declarações: declarações, credenciamento e procuração emitidos pelo editor. Só aqui se registra assinatura.',
  orcamento: 'Só em Comercial → Orçamentos. Não aparece nas abas de Documentos.',
};

const GROUP_HINTS: Record<DocumentTypeGroup, string> = {
  EMPRESA: 'Documentos da empresa. O vencimento é opcional.',
  CERTIDOES: 'Certidões, registros e alvarás da empresa: o documento pede o vencimento.',
  CONTABEIS: 'Balanços e demonstrações: o documento pede o exercício e não tem vencimento.',
  PESSOAIS: 'Documentos de uma pessoa: ao anexar, escolha de quem é. O vencimento é opcional.',
};

function TypeForm({ initial, editing, onClose }: { initial: DocumentTypeInput; editing?: DocumentTypeInfo; onClose: () => void }) {
  const create = useCreateDocumentType();
  const update = useUpdateDocumentType();
  const [values, setValues] = useState(initial);
  const [nameError, setNameError] = useState('');
  const pending = create.isPending || update.isPending;
  const grouped = values.page === 'habilitacao';
  const set = <K extends keyof DocumentTypeInput>(key: K, value: DocumentTypeInput[K]) => setValues((current) => ({ ...current, [key]: value }));
  const error = (create.error ?? update.error)?.message;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const body = newDocumentTypeInput(values.name, values.page, values.group);
    if (!body.name) {
      setNameError('Informe o nome do tipo.');
      return;
    }
    const done = { onSuccess: onClose };
    if (editing) update.mutate({ id: editing.id, body }, done);
    else create.mutate(body, done);
  }

  return (
    <form className="grid gap-3.5" onSubmit={submit} noValidate>
      <Field label="Nome" required error={nameError}>
        <Input aria-label="Nome do tipo" value={values.name} maxLength={120} data-dialog-autofocus
          onChange={(event) => { setNameError(''); set('name', event.target.value); }} />
      </Field>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <Field label="Página" hint={PAGE_HINTS[values.page]}>
          <Select aria-label="Página" value={values.page} onChange={(event) => set('page', event.target.value as DocumentPage)}>
            {DOCUMENT_PAGES.map((page) => <option key={page} value={page}>{DOCUMENT_PAGE_NAMES[page]}</option>)}
          </Select>
        </Field>
        {grouped && <Field label="Grupo" hint={GROUP_HINTS[values.group]}>
          <Select aria-label="Grupo" value={values.group} onChange={(event) => set('group', event.target.value as DocumentTypeGroup)}>
            {DOCUMENT_GROUPS.map((group) => <option key={group} value={group}>{DOCUMENT_GROUP_NAMES[group]}</option>)}
          </Select>
        </Field>}
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Todo documento tem emissão. Nos que vencem, a situação fica Vencendo a partir de 5 dias antes do vencimento.
      </p>
      {editing && editing.page !== values.page && (editing.page === 'declaracoes' || values.page === 'declaracoes') &&
        <InfoBanner variant="warn">Tipos com documentos não podem entrar nem sair de Declarações.</InfoBanner>}
      {editing && grouped && (editing.group === 'PESSOAIS') !== (values.group === 'PESSOAIS') &&
        <InfoBanner variant="warn">Tipos com documentos não podem mudar entre empresa e pessoa.</InfoBanner>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : editing ? 'Salvar' : 'Criar tipo'}</Button>
      </div>
    </form>
  );
}

function inputOf(type: DocumentTypeInfo): DocumentTypeInput {
  return { name: type.name, page: type.page, group: type.group };
}

/**
 * Configurações → Tipos de documento: os tipos padrão do sistema (iguais em toda conta, só leitura) e os que a conta cria.
 * A página diz onde o tipo aparece (as três abas de Documentos ou o Orçamento do Comercial) e o grupo organiza a
 * habilitação; arquivar tira o tipo das escolhas sem mexer nos documentos já guardados.
 */
export function DocumentTypesSettings() {
  const lists = useDomainLists();
  const archive = useArchiveDocumentType();
  const [params, setParams] = useSearchParams();
  const [showArchived, setShowArchived] = useState(false);
  const requested = params.get('nome');
  const requestedPage = DOCUMENT_PAGES.find((page) => page === params.get('pagina'));
  const notice = Number(params.get('edital'));
  const back = Number.isSafeInteger(notice) && notice > 0
    ? '/documentos?aba=' + (documentGroups.find((group) => group === requestedPage) ?? 'habilitacao') + '&edital=' + notice : null;
  const [form, setForm] = useState<{ initial: DocumentTypeInput; editing?: DocumentTypeInfo } | null>(() => requested
    ? { initial: newDocumentTypeInput(requested.slice(0, 120), requestedPage ?? 'habilitacao') } : null);

  function close() {
    setForm(null);
    if (requested) {
      const next = new URLSearchParams(params);
      next.delete('nome');
      next.delete('pagina');
      setParams(next, { replace: true });
    }
  }

  if (lists.isPending) return <LoadingBlock label="Carregando tipos de documento…" />;
  if (lists.isError) return <LoadError message={lists.error.message} retrying={lists.isFetching} onRetry={() => void lists.refetch()} />;
  const types = lists.data.documentTypes;
  const archivedCount = types.filter((type) => type.archived).length;
  const visible = types.filter((type) => showArchived || !type.archived);

  return (
    <section className="grid min-w-0 gap-4" aria-label="Tipos de documento">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">Tipos de documento</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Os tipos da sua empresa. Modelos, anexos e exigências dos editais usam esta lista.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {back && <Link to={back} className="text-sm font-semibold text-brand-700 underline dark:text-brand-300">Voltar ao edital</Link>}
          <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => setForm({ initial: newDocumentTypeInput('', 'habilitacao') })}>
            Novo tipo
          </Button>
        </div>
      </div>
      {archivedCount > 0 && <label className="flex w-fit items-center gap-2 text-sm">
        <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
        Mostrar arquivados ({archivedCount})
      </label>}
      {archive.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{archive.error.message}</p>}
      {DOCUMENT_PAGES.map((page) => {
        const items = visible.filter((type) => type.page === page).sort(compareDocumentTypes);
        return (
          <section key={page} className="grid gap-2" aria-label={DOCUMENT_PAGE_NAMES[page]}>
            <div>
              <h2 className="text-sm font-semibold">{DOCUMENT_PAGE_NAMES[page]}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{PAGE_HINTS[page]}</p>
            </div>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-4 py-3 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Nenhum tipo nesta página.
              </p>
            ) : (
              <CompactTable label={'Tipos · ' + DOCUMENT_PAGE_NAMES[page]} items={items} getKey={(type) => type.id}
                rowAction={{
                  label: (type) => 'Editar ' + type.name,
                  enabled: (type) => !type.system,
                  run: (type) => setForm({ initial: inputOf(type), editing: type }),
                }}
                columns={[
                  { key: 'name', label: 'Nome', render: (type) => <span className="break-words">{type.name}</span> },
                  ...(page === 'habilitacao' ? [{ key: 'group', label: 'Grupo', render: (type: DocumentTypeInfo) => DOCUMENT_GROUP_NAMES[type.group] }] : []),
                  { key: 'state', label: 'Situação', render: (type) => type.system
                    ? <Pill tone="brand">Padrão</Pill> : type.archived ? <Pill tone="muted">Arquivado</Pill> : <Pill tone="success">Ativo</Pill> },
                  { key: 'actions', label: 'Ações', className: 'w-px', render: (type) => type.system
                    ? <span className="block whitespace-nowrap text-right text-xs text-slate-500 dark:text-slate-400">Tipo do sistema</span>
                    : <div className="flex justify-end gap-1">
                      <DocumentIconButton icon={Pencil} tone="edit" label={'Editar ' + type.name}
                        onClick={() => setForm({ initial: inputOf(type), editing: type })} />
                      <DocumentIconButton icon={type.archived ? ArchiveRestore : Archive} tone="neutral"
                        label={(type.archived ? 'Reativar ' : 'Arquivar ') + type.name} disabled={archive.isPending}
                        onClick={() => archive.mutate({ id: type.id, archived: !type.archived })} />
                    </div> },
                ]} />
            )}
          </section>
        );
      })}
      {form && (
        <Dialog portal open centered size="card" title={form.editing ? 'Editar ' + form.editing.name : 'Novo tipo de documento'} onClose={close}>
          <TypeForm key={form.editing?.id ?? 'new'} initial={form.initial} editing={form.editing} onClose={close} />
        </Dialog>
      )}
    </section>
  );
}
