import { useImperativeHandle, useState, type Ref } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useConfirm } from '@ui/context/ConfirmContext';
import { normalizeSearchText } from '@ui/utils/text';
import { useDomainLists } from '../hooks/useDomainLists';
import { useDeleteVaultDocument, useOpenVaultDocument, useRecordDeclarationSignature, useSetPublicTechnicalEvidence, useSetTechnicalEvidence, useVaultDocuments, useVaultPeople } from '../hooks/useVault';
import { fetchContracts } from '../services/contractsService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { VaultDocument } from '../types';
import { CONSTITUTION_DOCUMENT_TYPES, DOCUMENT_CATEGORIES, documentGroup, isAccountingDocument, isDeclarationType } from '../../../api/src/domains';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';
import {
  DOCUMENT_STATUS_LABELS, DOCUMENT_STATUS_TONES, buildDocumentEntries,
  companyDocuments, documentReviewOn, documentTitle, findDocumentTypeInfo,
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
  constitution?: boolean;
}

type DocumentSection = 'qualification' | 'registry' | 'corporate' | 'accounting' | 'personal' | 'contracts' | 'supplier';

const sectionLabels: Record<DocumentSection, string> = {
  qualification: 'Documentos de habilitação',
  registry: 'Documentos de habilitação',
  corporate: DOCUMENT_CATEGORIES.corporate,
  accounting: DOCUMENT_CATEGORIES.financial,
  personal: 'Documentos pessoais',
  contracts: DOCUMENT_CATEGORIES.technical,
  supplier: 'Ficha Cadastral do Fornecedor',
};

const constitutionTitle = 'Contrato Social e Alterações';

function standing(document: VaultDocument, declarations: boolean): { label: string; tone: PillTone } {
  if (document.supersededAt) return { label: 'Via anterior', tone: 'muted' };
  if (declarations) {
    return document.signatureConfirmedAt ? { label: 'Assinatura registrada', tone: 'success' } : { label: 'Pendente', tone: 'warning' };
  }
  if (document.reviewOn) {
    if (document.status === 'EXPIRED') return { label: 'Revisão atrasada', tone: 'danger' };
    if (document.status === 'EXPIRING') return { label: 'Revisar em breve', tone: 'warning' };
    return { label: 'Revisão programada', tone: 'muted' };
  }
  return document.validUntil
    ? { label: DOCUMENT_STATUS_LABELS[document.status], tone: DOCUMENT_STATUS_TONES[document.status] }
    : { label: 'Sem validade', tone: 'muted' };
}

function TechnicalEvidence({ certificate, contracts, linkedIds, publicKeys, opener, storageAvailable }: {
  certificate: VaultDocument;
  contracts: VaultDocument[];
  linkedIds: number[];
  publicKeys: string[];
  opener: ReturnType<typeof useOpenVaultDocument>;
  storageAvailable: boolean;
}) {
  const change = useSetTechnicalEvidence();
  const changePublic = useSetPublicTechnicalEvidence();
  const [contractId, setContractId] = useState('');
  const linked = contracts.filter((contract) => linkedIds.includes(contract.id));
  const available = contracts.filter((contract) => !contract.supersededAt && !linkedIds.includes(contract.id));

  return (
    <section className="grid gap-2 border-t border-slate-200 pt-3 dark:border-slate-700" aria-label="Contratos comprobatórios">
      <p>Contratos comprobatórios</p>
      {linked.length === 0 && publicKeys.length === 0 && <p className="text-slate-500">Nenhum contrato vinculado.</p>}
      {linked.length > 0 && <ul className="grid gap-2">
        {linked.map((contract) => (
          <li key={contract.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="break-all">{contract.description || contract.fileName}</span>
            <div className="flex flex-wrap gap-2">
              <FilePreviewButton filename={contract.fileName} disabled={!storageAvailable} onClick={() => opener.open(contract)} />
              {!certificate.supersededAt && <Button type="button" size="sm" variant="ghost" disabled={change.isPending}
                onClick={() => change.mutate({ certificateId: certificate.id, contractId: contract.id, linked: false })}>Desvincular</Button>}
            </div>
          </li>
        ))}
      </ul>}
      {publicKeys.length > 0 && <ul className="grid gap-2">
        {publicKeys.map((contractKey) => <li key={contractKey} className="flex flex-wrap items-center justify-between gap-2">
          <Link to={'/contratos/' + encodeURIComponent(contractKey)} target="_blank" rel="noopener noreferrer"
            className="break-all text-brand-700 underline dark:text-brand-300">{contractKey}</Link>
          {!certificate.supersededAt && <Button type="button" size="sm" variant="ghost" disabled={changePublic.isPending}
            onClick={() => changePublic.mutate({ certificateId: certificate.id, contractKey, linked: false })}>Desvincular</Button>}
        </li>)}
      </ul>}
      {!certificate.supersededAt && (available.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Contrato para vincular" value={contractId} className="min-w-0 flex-1"
            onChange={(event) => setContractId(event.target.value)}>
            <option value="">Selecione um contrato</option>
            {available.map((contract) => <option key={contract.id} value={contract.id}>{contract.description || contract.fileName}</option>)}
          </Select>
          <Button type="button" size="sm" variant="secondary" disabled={!contractId || change.isPending}
            onClick={() => change.mutate({ certificateId: certificate.id, contractId: Number(contractId), linked: true },
              { onSuccess: () => setContractId('') })}>Vincular</Button>
        </div>
    ) : null)}
      {!certificate.supersededAt && <PublicContractPicker key={certificate.id} certificateId={certificate.id} linkedKeys={publicKeys} />}
      {(change.error || changePublic.error) && <p role="alert" className="text-red-700 dark:text-red-300">
        {(change.error ?? changePublic.error)?.message}
      </p>}
    </section>
  );
}

function PublicContractPicker({ certificateId, linkedKeys }: { certificateId: number; linkedKeys: string[] }) {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ q: search, includeClosed: 'true', excludeCommitments: 'true', perPage: '10', page: String(page) }).toString();
  const results = useQuery({
    queryKey: tendersQueryKeys.contractSearch(query),
    queryFn: ({ signal }) => fetchContracts(query, signal),
    enabled: search !== '',
  });
  const link = useSetPublicTechnicalEvidence();
  const submit = () => {
    setSearch(input.trim());
    setPage(1);
  };
  return <section className="grid gap-2" aria-label="Localizar contrato público">
    <div className="flex flex-wrap gap-2">
      <Input type="search" aria-label="Buscar contrato público" placeholder="Buscar contrato público" value={input}
        maxLength={120} className="min-w-40 flex-1" onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submit(); } }} />
      <Button type="button" size="sm" variant="secondary" disabled={!input.trim()} onClick={submit}>Buscar</Button>
    </div>
    {search && results.isPending && <p role="status">Buscando contratos públicos…</p>}
    {results.error && <LoadError message={results.error.message} onRetry={() => void results.refetch()} retrying={results.isFetching} />}
    {results.data?.items.length === 0 && <p role="status">Nenhum contrato público encontrado.</p>}
    {results.data && results.data.items.length > 0 && <ul className="grid gap-2">
      {results.data.items.map((contract) => <li key={contract.pncpControlNumber}
        className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 dark:border-slate-700">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2">{contract.contractObject}</p>
          <p className="break-words text-xs text-slate-500">{contract.pncpControlNumber}</p>
        </div>
        <Button type="button" size="sm" variant="secondary"
          disabled={link.isPending || linkedKeys.includes(contract.pncpControlNumber)}
          onClick={() => link.mutate({ certificateId, contractKey: contract.pncpControlNumber, linked: true })}>
          {linkedKeys.includes(contract.pncpControlNumber) ? 'Vinculado' : 'Vincular'}
        </Button>
      </li>)}
    </ul>}
    {results.data && results.data.totalPages > 1 && <div className="flex gap-2">
      <Button type="button" size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
      <Button type="button" size="sm" variant="secondary" disabled={page >= results.data.totalPages} onClick={() => setPage(page + 1)}>Próxima</Button>
    </div>}
    {link.error && <p role="alert" className="text-red-700 dark:text-red-300">{link.error.message}</p>}
  </section>;
}

export type DocumentFilesActions = { editFile: (document: VaultDocument) => void };

export function DocumentationFilesTab({ declarations = false, section = 'registry', year, person, workspace }: {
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
  year?: number;
  person?: {
    id?: number;
    disabled?: boolean;
    drafts?: readonly DocumentDraft[];
    onSaveDraft?: (draft: DocumentDraft) => void;
    onDiscardDraft?: (id: string) => void;
  };
}) {
  const documents = useVaultDocuments();
  const lists = useDomainLists();
  const qualification = section === 'qualification' && !declarations;
  const proposalsOnly = !!workspace && section === 'supplier';
  const inProfile = section === 'corporate' || section === 'accounting' || section === 'personal';
  const people = useVaultPeople(qualification);
  const opener = useOpenVaultDocument();
  const signature = useRecordDeclarationSignature();
  const remove = useDeleteVaultDocument();
  const confirm = useConfirm();
  const [search, setSearch] = useState(workspace?.filters?.search ?? '');
  const [category, setCategory] = useState(workspace?.filters?.category ?? '');
  const [form, setForm] = useState<DocumentFormTarget | null>(() => workspace?.personId
    ? { mode: 'create', owner: 'PESSOA', personId: workspace.personId } : null);
  const [draftPreview, setDraftPreview] = useState<File | null>(null);
  const types = lists.data?.documentTypes.filter((type) => {
    if (qualification) return !isDeclarationType(type.id) && type.category !== DOCUMENT_CATEGORIES.proposal;
    if (section === 'personal') return type.owner === 'PESSOA';
    if (type.owner !== 'EMPRESA') return false;
    if (declarations) return isDeclarationType(type.id);
    switch (section) {
      case 'qualification':
      case 'registry': return type.category === DOCUMENT_CATEGORIES.company || type.id === 'OUTRO_EMPRESA';
      case 'corporate': return type.category === DOCUMENT_CATEGORIES.corporate;
      case 'accounting': return type.category === DOCUMENT_CATEGORIES.financial;
      case 'contracts': return type.category === DOCUMENT_CATEGORIES.technical;
      case 'supplier': return type.id === (proposalsOnly ? 'PROPOSTA_COMERCIAL' : 'FICHA_CADASTRAL_FORNECEDOR');
    }
  });

  const storageAvailable = documents.data?.storageAvailable === true;
  const typeIds = new Set(types?.map(({ id }) => id));
  const allFiles = documents.data?.items ?? [];
  // Uma emissão tem ações de PDF e histórico na grade do editor. Os dados e a assinatura
  // continuam acessíveis pelo mesmo formulário do acervo, inclusive fora da página atual.
  const issued = new Set(workspace ? documents.data?.editorDocumentIds : []);
  const scopedFiles = qualification ? allFiles : section === 'personal'
    ? allFiles.filter(({ personId }) => personId === person?.id) : companyDocuments(allFiles);
  const files = scopedFiles.filter((document) => (typeIds.has(document.type)
    || (workspace && qualification && documentGroup(document.type) === 'habilitacao'))
    && (section !== 'accounting' || document.type === 'CERTIDAO_FALENCIA' || (document.accountingYear ?? undefined) === year));
  const constitutionFiles = files.filter((document) => CONSTITUTION_DOCUMENT_TYPES.includes(document.type));
  const mainConstitution = constitutionFiles.find(({ type, current }) => current && type === 'CONTRATO_SOCIAL_INDIVIDUAL')
    ?? constitutionFiles.find(({ current }) => current) ?? constitutionFiles[0];
  const regularFiles = files.filter((document) => !CONSTITUTION_DOCUMENT_TYPES.includes(document.type));
  const previousEvidence = files.filter(({ type, supersededAt }) =>
    supersededAt && (type === 'ATESTADO_CAPACIDADE' || type === 'CONTRATO_ATESTADO'));
  const previousIds = new Set(previousEvidence.map(({ id }) => id));
  const entries = declarations
    ? [...regularFiles].sort((a, b) => Number(Boolean(a.supersededAt)) - Number(Boolean(b.supersededAt)) || b.id - a.id)
      .map((document) => ({ document, history: [] }))
    : [...buildDocumentEntries(regularFiles.filter(({ id }) => !previousIds.has(id)), types),
      ...previousEvidence.map((document) => ({ document, history: [] }))];

  const peopleById = new Map(people.data?.items.map(({ id, name }) => [id, name]));
  const holderOf = (document: VaultDocument) => document.personId === null ? undefined : peopleById.get(document.personId);
  const titleOf = (document: VaultDocument) => {
    if (workspace && !findDocumentTypeInfo(types, document.type)) return document.fileName + ' · A classificar';
    const title = documentTitle(document, types);
    return document.type === 'ATESTADO_CAPACIDADE' || document.type === 'CONTRATO_ATESTADO'
      ? title + ' · ' + (document.description || document.fileName)
      : title;
  };
  const drafts = person?.drafts ?? [];
  const withAttachment = new Set([
    ...entries.filter(({ document }) => document.current && !document.supersededAt).map(({ document }) => document.type),
    ...drafts.map(({ values }) => values.type),
  ]);
  const rows: DocumentationRow[] = entries.map(({ document }) => ({
    type: document.type, title: titleOf(document), document,
    holder: qualification ? holderOf(document) : undefined,
    category: findDocumentTypeInfo(types, document.type)?.category
      ?? (document.personId !== null ? 'Documentos pessoais' : 'Outros documentos'),
  }));
  for (const draft of drafts) {
    const type = findDocumentTypeInfo(types, draft.values.type);
    if (type) rows.push({ type: type.id, title: type.name, category: 'Documentos pessoais', draft });
  }
  for (const type of types ?? []) {
    if ((workspace && type.id === 'PROPOSTA_COMERCIAL') || type.legacy || type.descriptionRequired || withAttachment.has(type.id) || CONSTITUTION_DOCUMENT_TYPES.includes(type.id)
      || (qualification && (type.owner !== 'EMPRESA' || (type.category !== DOCUMENT_CATEGORIES.company && type.id !== 'OUTRO_EMPRESA')))
      || (section === 'accounting' && year === undefined && isAccountingDocument(type))) continue;
    rows.push({ type: type.id, title: type.name, category: type.category ?? 'Outros documentos' });
  }
  // Procurações podem coexistir na mesma ficha. Uma linha vazia também permite cadastrar a próxima.
  if (section === 'personal' && withAttachment.has('PROCURACAO')) {
    const power = findDocumentTypeInfo(types, 'PROCURACAO');
    if (power) rows.push({ type: power.id, title: 'Nova procuração', category: 'Documentos pessoais' });
  }
  if ((section === 'corporate' || (qualification && constitutionFiles.length > 0)) && types?.length) rows.push({
    type: mainConstitution?.type ?? 'CONTRATO_SOCIAL_INDIVIDUAL', title: constitutionTitle,
    category: DOCUMENT_CATEGORIES.corporate, constitution: true, document: mainConstitution,
  });
  rows.sort((a, b) => {
    if (section === 'accounting') {
      const certificateLast = Number(a.type === 'CERTIDAO_FALENCIA') - Number(b.type === 'CERTIDAO_FALENCIA');
      if (certificateLast !== 0) return certificateLast;
    }
    return a.title.localeCompare(b.title, 'pt-BR');
  });
  const categories = [...new Set(rows.map((row) => row.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const query = normalizeSearchText(search);
  const visible = rows.filter((row) => (!row.document || !issued.has(row.document.id)) &&
    (!row.document?.originNoticeId || !workspace?.noticeId || row.document.originNoticeId === workspace.noticeId) &&
    (!category || row.category === category) &&
    normalizeSearchText([row.title, row.category, row.holder, row.document?.fileName, row.document?.description, row.document?.accountingYear,
      ...(row.constitution ? constitutionFiles.flatMap(({ fileName, description }) => [fileName, description]) : []),
    ].filter(Boolean).join(' ')).includes(query));
  const visibleFiles = visible.filter((row) => row.document && !row.constitution).length
    + (visible.some((row) => row.constitution) ? constitutionFiles.length : 0);
  const totalFiles = entries.filter(({document}) => !issued.has(document.id)).length + constitutionFiles.filter(d => !issued.has(d.id)).length;
  const label = proposalsOnly ? 'Propostas anexadas' : declarations ? 'Declarações' : sectionLabels[section];
  const showCategory = !inProfile && !declarations && !proposalsOnly;
  const selected = form?.mode === 'edit' ? files.find(({ id }) => id === form.document.id) ?? form.document : undefined;
  const draft = form?.mode === 'create' ? form.draft : undefined;
  const formType = form?.mode === 'edit' ? form.document.type : form?.type;
  const constitutionOpen = formType !== undefined && CONSTITUTION_DOCUMENT_TYPES.includes(formType);
  const history = entries.find(({ document }) => document.id === selected?.id)?.history ?? [];
  const readOnly = Boolean(selected && (!selected.current || selected.supersededAt ||
    (workspace && !findDocumentTypeInfo(types, selected.type))));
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
      byType: !!workspace && qualification && !type, personId: person?.id, declaration: declarations,
      originNoticeId: declarations ? workspace?.noticeId : undefined,
      accountingYear: type === 'CERTIDAO_FALENCIA' ? undefined : year, draft: pending });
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
          label={document.current && !document.supersededAt ? 'Editar arquivo' : 'Ver dados do arquivo'}
          onClick={() => openForm({ mode: 'edit', document })} />
        <DocumentIconButton icon={Trash2} tone="delete" label="Excluir arquivo"
          disabled={remove.isPending} onClick={() => void removeFile(document)} />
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
        {showCategory && <Select aria-label="Categoria" className="w-auto max-w-full" value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            workspace?.onFilter?.({ category: event.target.value, search });
          }}>
          <option value="">Todas as categorias</option>
          {categories.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>}
        {section !== 'supplier' && <Button type="button" icon={<Plus size={16} aria-hidden="true" />}
          disabled={!storageAvailable || !types?.some((type) => !type.legacy && type.owner === 'EMPRESA')} onClick={() => createDocument()}>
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
            : rows.length ? 'Nenhum resultado para os filtros selecionados.' : 'Nenhum tipo de documento disponível.'}
        </p>
      ) : (
        <CompactTable scrollRows={!inProfile} label={label} items={visible} getKey={(row) => row.document?.id ?? row.draft?.id ?? row.type}
          rowAction={{
            enabled: (row) => !person?.disabled && (Boolean(row.document || row.draft) || storageAvailable),
            label: (row) => row.document || row.draft || row.constitution ? row.title : 'Anexar ' + row.title,
            run: (row, element) => {
              element.focus({ preventScroll: true });
              if (row.document) openForm({ mode: 'edit', document: row.document });
              else createDocument(row.type, row.draft);
            },
          }}
          columns={[
            { key: 'title', label: declarations ? 'Declaração' : 'Documento', render: (row) => <div className="min-w-0 break-words [overflow-wrap:anywhere]">
              {row.title}
              {(section === 'personal' || (workspace && row.document?.type === 'PROCURACAO')) && (row.document || row.draft) && <p className="text-xs text-slate-500">
                {(row.document?.description || row.draft?.values.description) || (row.document?.fileName ?? row.draft?.file.name)}
              </p>}
              {(row.holder || (section !== 'accounting' && row.document?.accountingYear)) && <p className="text-xs text-slate-500">
                {[row.holder, row.document?.accountingYear].filter(Boolean).join(' · ')}
              </p>}
              {section === 'accounting' && row.type === 'CERTIDAO_FALENCIA' &&
                <p className="text-xs text-slate-500">Validade independente do exercício</p>}
              {row.document?.updatedAt && <p className="text-xs text-slate-500 sm:hidden">
                {formatIsoDateTime(row.document.updatedAt)}
              </p>}
            </div> },
            ...(showCategory ? [{ key: 'category', label: 'Categoria', render: (row: DocumentationRow) => row.category }] : []),
            { key: 'status', label: 'Situação', render: ({ document, constitution, draft }) => {
              if (draft) return <Pill tone="warning">Aguarda envio</Pill>;
              if (constitution && constitutionFiles.length > 1) return <Pill tone="muted">{constitutionFiles.length} arquivos</Pill>;
              if (!document) return <Pill tone="muted">Sem arquivo</Pill>;
              const state = standing(document, declarations);
              return <Pill tone={state.tone}>{state.label}</Pill>;
            } },
            { key: 'validUntil', label: 'Prazo', render: ({ document, draft }) => {
              const review = document?.reviewOn ?? (draft && documentReviewOn(draft.values));
              return review ? 'Revisar em ' + formatIsoDate(review) : formatIsoDate(document?.validUntil ?? draft?.values.validUntil);
            } },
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
        types={!workspace && qualification && form?.mode === 'create' && !form.type
          ? types?.filter(({ category, id }) => category === DOCUMENT_CATEGORIES.company || id === 'OUTRO_EMPRESA') : types}
        people={people.data?.items ?? []} storageAvailable={storageAvailable} readOnly={readOnly} removing={remove.isPending}
        companyCnpj={section === 'personal' ? undefined : documents.data?.companyCnpj}
        accountingYears={documents.data?.accountingYears} onSaveDraft={stage} onClose={() => { setForm(null); workspace?.onClose(); }}
        fileActions={selected ? <>
          <FilePreviewButton filename={selected.fileName} compact disabled={!storageAvailable} onClick={() => opener.open(selected)} />
          <DocumentIconButton label="Excluir arquivo" tone="delete" disabled={remove.isPending}
            icon={Trash2} onClick={() => void removeFile(selected)} />
        </> : draft && <>
          <FilePreviewButton filename={draft.file.name} compact onClick={() => setDraftPreview(draft.file)} />
          <DocumentIconButton label="Descartar anexo pendente" tone="delete" icon={Trash2}
            onClick={() => { person?.onDiscardDraft?.(draft.id); setForm(null); }} />
        </>}>
        {selected?.type === 'ATESTADO_CAPACIDADE' && <TechnicalEvidence key={selected.id}
          certificate={selected} opener={opener} storageAvailable={storageAvailable}
          contracts={files.filter((file) => file.type === 'CONTRATO_ATESTADO' && (selected.supersededAt || !file.supersededAt))}
          publicKeys={(documents.data?.publicTechnicalEvidence ?? [])
            .filter(({ certificateId }) => certificateId === selected.id).map(({ contractKey }) => contractKey)}
          linkedIds={(documents.data?.technicalEvidence ?? [])
            .filter(({ certificateId }) => certificateId === selected.id).map(({ contractId }) => contractId)} />}
        {!constitutionOpen && history.length > 0 && <section className="grid gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-700">
          <p>Arquivos anteriores</p>
          <ul className="grid gap-1">{history.map((document) => relatedFile(document, formatIsoDate(document.issuedOn ?? document.createdAt)))}</ul>
        </section>}
        {constitutionOpen && <section className="grid gap-2 border-t border-slate-200 pt-3 text-sm dark:border-slate-700">
          <p>{constitutionTitle}</p>
          {constitutionFiles.some(({ id }) => id !== selected?.id) && <ul className="grid gap-1">
            {constitutionFiles.filter(({ id }) => id !== selected?.id).map((document) => relatedFile(document, documentTitle(document, types)))}
          </ul>}
          <div className="flex flex-wrap gap-2">
            {(types ?? []).filter((type) => CONSTITUTION_DOCUMENT_TYPES.includes(type.id) && !type.legacy && type.id !== formType)
              .map((type) => <Button key={type.id} type="button" variant="secondary" size="sm" disabled={!storageAvailable}
                onClick={() => createDocument(type.id)}>Anexar {type.name}</Button>)}
            {selected && !findDocumentTypeInfo(types, selected.type)?.legacy &&
              <Button type="button" variant="secondary" size="sm" disabled={!storageAvailable}
                onClick={() => createDocument(selected.type)}>Adicionar outro arquivo</Button>}
          </div>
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
