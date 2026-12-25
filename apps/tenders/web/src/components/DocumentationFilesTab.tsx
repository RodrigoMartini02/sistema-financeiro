import { useImperativeHandle, useState, type Ref } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useConfirm } from '@ui/context/ConfirmContext';
import { normalizeSearchText } from '@ui/utils/text';
import {
  DOCUMENT_GROUP_NAMES, isPersonalDocument, personRequiredDocumentTypes,
} from '../../../api/src/domains';
import { useDocumentWriteAccess } from '../hooks/useDocumentWriteAccess';
import { useDomainLists } from '../hooks/useDomainLists';
import { useNow } from '../hooks/useNow';
import { useDeleteVaultDocument, useOpenVaultDocument, useRecordDeclarationSignature, useVaultDocuments, useVaultPeople } from '../hooks/useVault';
import type { DocumentTypeInfo, VaultDocument } from '../types';
import { formatIsoDate, formatIsoDateTime, getBrasiliaTodayIso } from '../utils/dates';
import {
  DOCUMENT_STATUS_LABELS, DOCUMENT_STATUS_TONES, buildDocumentEntries, companyDocuments, documentCountdownLabel,
  documentStandingOn, documentTitle, findDocumentTypeInfo,
} from '../utils/vault';
import { DocumentFormDialog, type DocumentDraft, type DocumentFormTarget } from './DocumentFormDialog';
import { AttachmentPreviewDialog, FilePreviewButton } from './AttachmentPreviewDialog';
import { DocumentIconButton } from './DocumentIconButton';
import { CompactTable } from './ListView';
import { LoadError, LoadingBlock } from './LoadStates';
import { Pill, type PillTone } from './Pill';

interface DocumentationRow {
  type: string;
  title: string;
  category: string;
  holder?: string;
  document?: VaultDocument;
  draft?: DocumentDraft;
}

/**
 * As grades do acervo. Cada uma mostra os tipos da conta pelos atributos: habilitação (página "habilitacao"), proposta
 * (página "proposta", só os anexos) e documentos de uma pessoa.
 */
type DocumentSection = 'qualification' | 'proposal' | 'personal';

const sectionLabels: Record<DocumentSection, string> = {
  qualification: 'Documentos de habilitação',
  proposal: 'Anexos da proposta',
  personal: 'Documentos pessoais',
};

function sectionAccepts(section: DocumentSection, declarations: boolean, type: DocumentTypeInfo): boolean {
  if (type.page === 'orcamento') return false;
  if (declarations) return type.page === 'declaracoes';
  switch (section) {
    case 'qualification': return type.page === 'habilitacao';
    case 'proposal': return type.page === 'proposta';
    case 'personal': return isPersonalDocument(type);
  }
}

/** O grupo do tipo (task B); documento vinculado a uma pessoa é Pessoais. */
function typeCategory(type: DocumentTypeInfo | undefined, document?: VaultDocument): string {
  if (document?.personId != null || isPersonalDocument(type)) return DOCUMENT_GROUP_NAMES.PESSOAIS;
  return type ? DOCUMENT_GROUP_NAMES[type.group] : 'A classificar';
}

/** Válido, Vencendo (até 5 dias) ou Vencido, com o contador de dias; declarações mostram a assinatura. */
function standing(document: Pick<VaultDocument, 'status' | 'daysToExpire' | 'signatureConfirmedAt'>,
  declarations: boolean): { label: string; detail?: string; tone: PillTone } {
  if (declarations) {
    return document.signatureConfirmedAt ? { label: 'Assinatura registrada', tone: 'success' } : { label: 'Pendente', tone: 'warning' };
  }
  return {
    label: DOCUMENT_STATUS_LABELS[document.status],
    detail: documentCountdownLabel(document.daysToExpire),
    tone: DOCUMENT_STATUS_TONES[document.status],
  };
}

export type DocumentFilesActions = { editFile: (document: VaultDocument) => void };

export function DocumentationFilesTab({ declarations = false, section = 'qualification', person, workspace }: {
  workspace?: {
    actions: Ref<DocumentFilesActions>;
    filters?: { search: string; category: string };
    onFilter?: (filters: { search: string; category: string }) => void;
    personId?: number;
    noticeId?: number;
    onClose: () => void;
  };
  declarations?: boolean;
  section?: DocumentSection;
  person?: {
    id?: number;
    /** Os papéis atuais da pessoa no formulário: decidem quais obrigatórios ganham linha vazia na ficha. */
    roles?: readonly string[];
    disabled?: boolean;
    drafts?: readonly DocumentDraft[];
    onSaveDraft?: (draft: DocumentDraft) => void;
    onDiscardDraft?: (id: string) => void;
  };
}) {
  const documents = useVaultDocuments();
  const lists = useDomainLists();
  const qualification = section === 'qualification' && !declarations;
  // O dia de Brasília, renovado pelo relógio: a situação e o contador viram de um dia para o outro com a tela aberta.
  const today = getBrasiliaTodayIso(useNow());
  const proposalsOnly = section === 'proposal';
  const inProfile = section === 'personal';
  const people = useVaultPeople(qualification);
  const opener = useOpenVaultDocument();
  const signature = useRecordDeclarationSignature();
  const remove = useDeleteVaultDocument();
  const confirm = useConfirm();
  const { canWrite, ownPersonIds } = useDocumentWriteAccess();
  // Anexar nesta grade: a da ficha é da pessoa (ainda sem ficha, os anexos ficam pendentes); as outras são da empresa.
  // Na habilitação, o dependente com ficha própria ainda anexa os documentos pessoais dele (task F).
  const canAttachCompany = canWrite(null);
  const canAttachRow = section === 'personal' ? person?.id === undefined || canWrite(person.id) : canAttachCompany;
  const ownOnly = !canAttachCompany && qualification && ownPersonIds.size > 0;
  const canAttach = canAttachRow || ownOnly;
  const [search, setSearch] = useState(workspace?.filters?.search ?? '');
  const [category, setCategory] = useState(workspace?.filters?.category ?? '');
  const [form, setForm] = useState<DocumentFormTarget | null>(() => workspace?.personId
    ? { mode: 'create', owner: 'PESSOA', personId: workspace.personId } : null);
  const [draftPreview, setDraftPreview] = useState<File | null>(null);
  // O catálogo inteiro da conta (com os arquivados, que ainda nomeiam documentos antigos) e os tipos desta grade.
  const catalog = lists.data?.documentTypes;
  const types = catalog?.filter((type) => sectionAccepts(section, declarations, type));
  const typeOf = (id: string) => findDocumentTypeInfo(catalog, id);

  const storageAvailable = documents.data?.storageAvailable === true;
  const typeIds = new Set(types?.map(({ id }) => id));
  const allFiles = documents.data?.items ?? [];
  // Uma emissão tem ações de PDF e histórico na grade do editor. Os dados e a assinatura
  // continuam acessíveis pelo mesmo formulário do acervo, inclusive fora da página atual.
  const issued = new Set(workspace ? documents.data?.editorDocumentIds : []);
  const scopedFiles = qualification ? allFiles : section === 'personal'
    ? allFiles.filter(({ personId }) => personId === person?.id) : companyDocuments(allFiles);
  const files = scopedFiles.filter((document) => (typeIds.has(document.type)
    || (workspace && qualification && !typeOf(document.type))));
  // As vias antigas (inclusive das declarações) ficam só no histórico do documento.
  const entries = declarations
    ? buildDocumentEntries(files, types).sort((a, b) => b.document.id - a.document.id)
    : buildDocumentEntries(files, types);

  const peopleById = new Map(people.data?.items.map(({ id, name }) => [id, name]));
  const holderOf = (document: VaultDocument) => document.personId === null ? undefined : peopleById.get(document.personId);
  const titleOf = (document: VaultDocument) => {
    const type = typeOf(document.type);
    if (workspace && !type) return document.fileName + ' · A classificar';
    return documentTitle(document, catalog);
  };
  const drafts = person?.drafts ?? [];
  const withAttachment = new Set([
    ...entries.filter(({ document }) => document.current && !document.supersededAt).map(({ document }) => document.type),
    ...drafts.map(({ values }) => values.type),
  ]);
  const rows: DocumentationRow[] = entries.map(({ document }) => ({
    type: document.type, title: titleOf(document), document,
    holder: qualification ? holderOf(document) : undefined,
    category: typeCategory(typeOf(document.type), document),
  }));
  for (const draft of drafts) {
    const type = typeOf(draft.values.type);
    if (type) rows.push({ type: type.id, title: type.name, category: typeCategory(type), draft });
  }
  // Uma linha vazia por tipo ativo sem arquivo. Tipos de pessoa só têm linha vazia na ficha da pessoa, e lá só os
  // obrigatórios dela: Documento pessoal sempre e Procuração para o Representante que não é sócio-administrador.
  const requiredHere = inProfile ? new Set(personRequiredDocumentTypes(person?.roles ?? [])) : null;
  for (const type of types ?? []) {
    if (type.archived || withAttachment.has(type.id) || proposalsOnly
      || (qualification && isPersonalDocument(type)) || (requiredHere && !requiredHere.has(type.id))) continue;
    rows.push({ type: type.id, title: type.name, category: typeCategory(type) });
  }
  rows.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const categories = [...new Set(rows.map((row) => row.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const query = normalizeSearchText(search);
  const visible = rows.filter((row) => (!row.document || !issued.has(row.document.id)) &&
    (!row.document?.originNoticeId || !workspace?.noticeId || row.document.originNoticeId === workspace.noticeId) &&
    (!category || row.category === category) &&
    normalizeSearchText([row.title, row.category, row.holder, row.document?.fileName, row.document?.description, row.document?.accountingYear,
    ].filter(Boolean).join(' ')).includes(query));
  const visibleFiles = visible.filter((row) => row.document).length;
  const totalFiles = entries.filter(({ document }) => !issued.has(document.id)).length;
  const label = declarations ? 'Declarações' : sectionLabels[section];
  const showCategory = qualification;
  const selected = form?.mode === 'edit' ? files.find(({ id }) => id === form.document.id) ?? form.document : undefined;
  const draft = form?.mode === 'create' ? form.draft : undefined;
  const history = entries.find(({ document }) => document.id === selected?.id)?.history ?? [];
  const readOnly = Boolean(selected && (!selected.current || selected.supersededAt ||
    (workspace && !typeOf(selected.type)) || !canWrite(selected.personId)));
  const stage = form?.mode === 'create' && (person?.id === undefined || draft) ? person?.onSaveDraft : undefined;

  function openForm(target: DocumentFormTarget) {
    signature.reset();
    remove.reset();
    setForm(target);
  }
  useImperativeHandle(workspace?.actions, () => ({
    editFile: (document: VaultDocument) => openForm({ mode: 'edit', document }),
  }));

  function createDocument(type?: string, pending?: DocumentDraft) {
    openForm({ mode: 'create', owner: section === 'personal' ? 'PESSOA' : 'EMPRESA', type,
      byType: qualification && !type, personId: person?.id, declaration: declarations,
      originNoticeId: declarations ? workspace?.noticeId : undefined, draft: pending });
  }

  async function removeFile(document: VaultDocument) {
    if (!await confirm({
      title: 'Excluir arquivo?', message: document.fileName + ' será apagado.',
      confirmLabel: 'Excluir', variant: 'danger', portal: true,
    })) return;
    remove.mutate(document.id, { onSuccess: () => {
      if (document.id === selected?.id) setForm(null);
    } });
  }

  function relatedFile(document: VaultDocument, label: string) {
    return <li key={document.id} className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{label} · {document.fileName}</span>
      <div className="ml-auto flex gap-1">
        <FilePreviewButton filename={document.fileName} compact disabled={!storageAvailable} onClick={() => opener.open(document)} />
        <DocumentIconButton icon={Pencil} tone="edit"
          label={document.current && !document.supersededAt && canWrite(document.personId) ? 'Editar arquivo' : 'Ver dados do arquivo'}
          onClick={() => openForm({ mode: 'edit', document })} />
        {canWrite(document.personId) && <DocumentIconButton icon={Trash2} tone="delete" label="Excluir arquivo"
          disabled={remove.isPending} onClick={() => void removeFile(document)} />}
      </div>
    </li>;
  }

  if (proposalsOnly && !visible.length && !form && !query && !documents.isError && !lists.isError) return null;
  return (
    <section className="tenders-documents-grid flex min-h-0 min-w-0 flex-1 flex-col gap-3" aria-label={label}>
      {proposalsOnly && !!visible.length && <h2 className="text-sm font-semibold">{label}</h2>}
      {!inProfile && (!proposalsOnly || totalFiles > 1 || !!search) &&
        <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <Input type="search" aria-label={declarations ? 'Buscar declaração' : 'Buscar documento'} placeholder={declarations ? 'Buscar declaração' : 'Buscar documento'}
            value={search} onChange={(event) => {
              setSearch(event.target.value);
              workspace?.onFilter?.({ search: event.target.value, category });
            }} />
        </div>
        {showCategory && <Select aria-label="Grupo" className="w-auto max-w-full" value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            workspace?.onFilter?.({ category: event.target.value, search });
          }}>
          <option value="">Todos os grupos</option>
          {categories.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>}
        {!proposalsOnly && canAttach && <Button type="button" icon={<Plus size={16} aria-hidden="true" />}
          disabled={!storageAvailable || (!qualification && !types?.some((type) => !type.archived))} onClick={() => createDocument()}>
          {declarations ? (workspace ? 'Anexar declaração' : 'Adicionar declaração') : 'Adicionar documento'}
        </Button>}
      </div>}
      {lists.isError && <LoadError title="Não foi possível carregar os tipos de documento" message={lists.error.message}
        onRetry={() => void lists.refetch()} retrying={lists.isFetching} />}
      {documents.data && !storageAvailable && <InfoBanner variant="warn">O envio e a abertura de arquivos estão indisponíveis agora.</InfoBanner>}
      {qualification && people.isError && <LoadError title="Não foi possível carregar os nomes dos titulares"
        message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />}
      {documents.isPending || (lists.isPending && rows.length === 0) ? <LoadingBlock label={'Carregando ' + label.toLowerCase() + '…'} /> : documents.isError && !documents.data ? (
        <LoadError message={documents.error.message} onRetry={() => void documents.refetch()} retrying={documents.isFetching} />
      ) : visible.length === 0 ? (
        <p role="status" className="rounded-xl border border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {workspace && !query && !category ? 'Nenhum anexo para exibir.'
            : rows.length ? 'Nenhum resultado para os filtros selecionados.'
            : 'Nenhum tipo de documento para esta área. Crie os tipos em Configurações → Tipos de documento.'}
        </p>
      ) : (
        <CompactTable scrollRows={!inProfile} label={label} items={visible} getKey={(row) => row.document?.id ?? row.draft?.id ?? row.type}
          rowAction={{
            enabled: (row) => !person?.disabled && (Boolean(row.document || row.draft) || (storageAvailable && canAttachRow)),
            label: (row) => row.document || row.draft ? row.title : 'Anexar ' + row.title,
            run: (row, element) => {
              element.focus({ preventScroll: true });
              if (row.document) openForm({ mode: 'edit', document: row.document });
              else createDocument(row.type, row.draft);
            },
          }}
          columns={[
            { key: 'title', label: declarations ? 'Declaração' : 'Documento', render: (row) => <div className="min-w-0 break-words [overflow-wrap:anywhere]">
              {row.title}
              {/* Documentos do mesmo tipo convivem: a descrição diferencia as linhas. */}
              {(((section === 'personal' || (workspace && row.document?.personId != null)) && (row.document || row.draft))
                || row.document?.description) && <p className="text-xs text-slate-500">
                {(row.document?.description || row.draft?.values.description) || (row.document?.fileName ?? row.draft?.file.name)}
              </p>}
              {row.holder && <p className="text-xs text-slate-500">{row.holder}</p>}
              {row.document?.updatedAt && <p className="text-xs text-slate-500 sm:hidden">
                {formatIsoDateTime(row.document.updatedAt)}
              </p>}
            </div> },
            ...(showCategory ? [{ key: 'category', label: 'Grupo', render: (row: DocumentationRow) => row.category }] : []),
            ...(qualification ? [{ key: 'accountingYear', label: 'Exercício',
              render: ({ document }: DocumentationRow) => document?.accountingYear ?? '—' }] : []),
            { key: 'status', label: 'Situação', render: ({ document, draft }) => {
              if (!document && !draft?.values.validUntil) return <Pill tone="muted">Sem arquivo</Pill>;
              // A situação sai do vencimento e do dia de hoje (não do momento em que a lista foi carregada).
              const state = standing(document ? { ...document, ...documentStandingOn(document.validUntil, today) }
                : documentStandingOn(draft!.values.validUntil, today), declarations);
              // No celular, o contador desce para baixo da pílula e a coluna Documento não fica espremida.
              return <div className="grid justify-items-start gap-0.5">
                <Pill tone={state.tone}>{state.label}{state.detail && <span className="hidden sm:inline">{' · ' + state.detail}</span>}</Pill>
                {state.detail && <span className="text-xs text-slate-500 dark:text-slate-400 sm:hidden">{state.detail}</span>}
              </div>;
            } },
            { key: 'validUntil', label: 'Vencimento', render: ({ document, draft }) =>
              formatIsoDate(document?.validUntil ?? draft?.values.validUntil) },
            ...(declarations ? [{ key: 'signedAt', label: 'Registro de assinatura',
              render: ({ document }: DocumentationRow) => formatIsoDateTime(document?.signatureConfirmedAt) }] : []),
            { key: 'updatedAt', label: 'Atualizado em', render: ({ document }) => formatIsoDateTime(document?.updatedAt) },
            { key: 'file', label: 'Arquivo', className: 'w-px text-center',
              render: ({ document, draft }) => <div className="flex justify-center">
                {document && <FilePreviewButton filename={document.fileName} compact disabled={!storageAvailable || person?.disabled} onClick={() => opener.open(document)} />}
                {draft && <FilePreviewButton filename={draft.file.name} compact disabled={person?.disabled} onClick={() => setDraftPreview(draft.file)} />}
              </div>,
            },
          ]} />
      )}
      {!inProfile && totalFiles > 0 && <p aria-live="polite" className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
        {visibleFiles} de {totalFiles} {declarations ? 'declarações anexadas' : 'documentos anexados'}
      </p>}
      <DocumentFormDialog target={selected ? { mode: 'edit', document: selected } : form}
        types={catalog} options={(type) => sectionAccepts(section, declarations, type) && (canAttachCompany || isPersonalDocument(type))}
        allowCreateType={qualification && canAttachCompany}
        people={(people.data?.items ?? []).filter(({ id }) => !ownOnly || form?.mode !== 'create' || ownPersonIds.has(id))} storageAvailable={storageAvailable} readOnly={readOnly} removing={remove.isPending}
        accountingYears={documents.data?.accountingYears} onSaveDraft={stage} onClose={() => { setForm(null); workspace?.onClose(); }}
        fileActions={selected ? <>
          <FilePreviewButton filename={selected.fileName} compact disabled={!storageAvailable} onClick={() => opener.open(selected)} />
          {canWrite(selected.personId) && <DocumentIconButton label="Excluir arquivo" tone="delete" disabled={remove.isPending}
            icon={Trash2} onClick={() => void removeFile(selected)} />}
        </> : draft && <>
          <FilePreviewButton filename={draft.file.name} compact onClick={() => setDraftPreview(draft.file)} />
          <DocumentIconButton label="Descartar anexo pendente" tone="delete" icon={Trash2}
            onClick={() => { person?.onDiscardDraft?.(draft.id); setForm(null); }} />
        </>}>
        {history.length > 0 && <section className="grid gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-700">
          <p>Arquivos anteriores</p>
          <ul className="grid gap-1">{history.map((document) => relatedFile(document, formatIsoDate(document.issuedOn ?? document.createdAt)))}</ul>
        </section>}
        {declarations && selected && !readOnly && <div className="flex items-center justify-between gap-2 text-sm">
          <span>Assinatura · {formatIsoDateTime(selected.signatureConfirmedAt)}</span>
          <Button type="button" variant="secondary" size="sm" disabled={signature.isPending}
            onClick={() => signature.mutate({ id: selected.id, signed: !selected.signatureConfirmedAt })}>
            {selected.signatureConfirmedAt ? 'Desfazer registro' : 'Marcar como assinada'}
          </Button>
        </div>}
        {(draft?.error || signature.error || remove.error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {draft?.error ?? (signature.error ?? remove.error)?.message}
        </p>}
      </DocumentFormDialog>
      {opener.preview}
      {draftPreview && <AttachmentPreviewDialog file={draftPreview} title={draftPreview.name} onClose={() => setDraftPreview(null)} />}
    </section>
  );
}
