import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { DOCUMENT_PAGES, DOCUMENT_PAGE_NAMES, documentGroups } from '../../../../api/src/domains';
import { useDomainLists } from '../../hooks/useDomainLists';
import { newDocumentTypeInput, useArchiveDocumentType, useCreateDocumentType, useUpdateDocumentType } from '../../hooks/useDocumentTypes';
import type { DocumentTypeInput } from '../../services/documentTypesService';
import type { DocumentOwner, DocumentPage, DocumentTypeInfo } from '../../types';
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

/** O que a página permite: proposta e orçamento são da empresa; exercício e atestado só na habilitação, sem pessoa. */
function allowed(page: DocumentPage, owner: DocumentOwner) {
  const company = page === 'proposta' || page === 'orcamento';
  return { person: !company, accounting: page === 'habilitacao' && owner === 'EMPRESA', contract: page === 'habilitacao' && owner === 'EMPRESA' };
}

function normalized(input: DocumentTypeInput): DocumentTypeInput {
  const rules = allowed(input.page, input.owner);
  const owner = rules.person ? input.owner : 'EMPRESA';
  const checked = allowed(input.page, owner);
  return {
    ...input,
    name: input.name.trim(),
    owner,
    accountingYear: checked.accounting && input.accountingYear,
    linksContract: checked.contract && input.linksContract,
    defaultValidityDays: input.validityRequired ? input.defaultValidityDays : null,
    issuerUrl: input.issuerUrl?.trim() || null,
  };
}

function TypeForm({ initial, editing, onClose }: { initial: DocumentTypeInput; editing?: DocumentTypeInfo; onClose: () => void }) {
  const create = useCreateDocumentType();
  const update = useUpdateDocumentType();
  const [values, setValues] = useState(initial);
  const [nameError, setNameError] = useState('');
  const pending = create.isPending || update.isPending;
  const rules = allowed(values.page, values.owner);
  const set = <K extends keyof DocumentTypeInput>(key: K, value: DocumentTypeInput[K]) => setValues((current) => ({ ...current, [key]: value }));
  const error = (create.error ?? update.error)?.message;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const body = normalized(values);
    if (!body.name) {
      setNameError('Informe o nome do tipo.');
      return;
    }
    if (body.issuerUrl && !/^https?:\/\//i.test(body.issuerUrl)) return;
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
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Página" hint={PAGE_HINTS[values.page]}>
          <Select aria-label="Página" value={values.page} onChange={(event) => set('page', event.target.value as DocumentPage)}>
            {DOCUMENT_PAGES.map((page) => <option key={page} value={page}>{DOCUMENT_PAGE_NAMES[page]}</option>)}
          </Select>
        </Field>
        <Field label="Titular">
          <Select aria-label="Titular" value={rules.person ? values.owner : 'EMPRESA'} disabled={!rules.person}
            onChange={(event) => set('owner', event.target.value as DocumentOwner)}>
            <option value="EMPRESA">Empresa</option>
            <option value="PESSOA">Pessoa (sócio, procurador…)</option>
          </Select>
        </Field>
      </div>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-1 text-sm font-medium">Opções</legend>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={values.validityRequired} onChange={(event) => set('validityRequired', event.target.checked)} />
          <span>Exige validade<span className="block text-xs text-slate-500 dark:text-slate-400">A data de validade é obrigatória ao anexar.</span></span>
        </label>
        {values.validityRequired && <div className="ml-6 max-w-48">
          <Field label="Prazo padrão em dias" hint="Só sugere a data; vale a do documento.">
            <Input aria-label="Prazo padrão em dias" type="number" min={1} max={3650} value={values.defaultValidityDays ?? ''}
              onChange={(event) => set('defaultValidityDays', event.target.value === '' ? null : Number(event.target.value))} />
          </Field>
        </div>}
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={values.latestOnly} onChange={(event) => set('latestOnly', event.target.checked)} />
          <span>Substitui o anterior<span className="block text-xs text-slate-500 dark:text-slate-400">Um arquivo novo vira o vigente e o antigo vai para o histórico.</span></span>
        </label>
        {rules.accounting && <label className="flex items-start gap-2">
          <input type="checkbox" checked={values.accountingYear} onChange={(event) => set('accountingYear', event.target.checked)} />
          <span>Por exercício contábil<span className="block text-xs text-slate-500 dark:text-slate-400">Balanços e demonstrações: o arquivo pertence a um ano.</span></span>
        </label>}
        {rules.contract && <label className="flex items-start gap-2">
          <input type="checkbox" checked={values.linksContract} onChange={(event) => set('linksContract', event.target.checked)} />
          <span>Vincula contratos<span className="block text-xs text-slate-500 dark:text-slate-400">Atestados: permite vincular os contratos que os comprovam.</span></span>
        </label>}
      </fieldset>
      <Field label="Link do emissor" hint="Opcional. Site onde o documento é emitido."
        error={values.issuerUrl && !/^https?:\/\//i.test(values.issuerUrl.trim()) ? 'Use um endereço http ou https.' : undefined}>
        <Input aria-label="Link do emissor" type="url" maxLength={300} value={values.issuerUrl ?? ''}
          onChange={(event) => set('issuerUrl', event.target.value)} />
      </Field>
      {editing && editing.page !== values.page && (editing.page === 'declaracoes' || values.page === 'declaracoes') &&
        <InfoBanner variant="warn">Tipos com documentos não podem entrar nem sair de Declarações.</InfoBanner>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={pending}>{pending ? 'Salvando…' : editing ? 'Salvar' : 'Criar tipo'}</Button>
      </div>
    </form>
  );
}

function inputOf(type: DocumentTypeInfo): DocumentTypeInput {
  const { id: _id, archived: _archived, ...input } = type;
  return input;
}

/**
 * Configurações → Tipos de documento: cada conta cria os tipos que usa. A página diz onde o tipo aparece (as três abas de
 * Documentos ou o Orçamento do Comercial); arquivar tira o tipo das escolhas sem mexer nos documentos já guardados.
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
    ? { initial: newDocumentTypeInput(requested.slice(0, 120), requestedPage ?? 'habilitacao', 'EMPRESA') } : null);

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
          <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => setForm({ initial: newDocumentTypeInput('', 'habilitacao', 'EMPRESA') })}>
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
        const items = visible.filter((type) => type.page === page);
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
                rowAction={{ label: (type) => 'Editar ' + type.name, run: (type) => setForm({ initial: inputOf(type), editing: type }) }}
                columns={[
                  { key: 'name', label: 'Nome', render: (type) => <span className="break-words">{type.name}</span> },
                  { key: 'owner', label: 'Titular', render: (type) => type.owner === 'PESSOA' ? 'Pessoa' : 'Empresa' },
                  { key: 'validity', label: 'Validade', render: (type) => type.validityRequired
                    ? 'Obrigatória' + (type.defaultValidityDays ? ' · ' + type.defaultValidityDays + ' dias' : '') : '—' },
                  { key: 'options', label: 'Opções', render: (type) => [
                    type.latestOnly && 'Substitui o anterior',
                    type.accountingYear && 'Por exercício',
                    type.linksContract && 'Vincula contratos',
                  ].filter(Boolean).join(' · ') || '—' },
                  { key: 'state', label: 'Situação', render: (type) => type.archived
                    ? <Pill tone="muted">Arquivado</Pill> : <Pill tone="success">Ativo</Pill> },
                  { key: 'actions', label: 'Ações', className: 'w-px', render: (type) => <div className="flex justify-end gap-1">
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
