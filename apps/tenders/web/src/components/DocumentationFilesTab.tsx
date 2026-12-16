import { useRef, useState, type ChangeEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Paperclip, Plus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useConfirm } from '@ui/context/ConfirmContext';
import { normalizeSearchText } from '@ui/utils/text';
import { useDomainLists } from '../hooks/useDomainLists';
import { useDeleteVaultDocument, useOpenVaultDocument, useRecordDeclarationSignature, useSetPublicTechnicalEvidence, useSetTechnicalEvidence, useVaultDocuments, useVaultPeople } from '../hooks/useVault';
import { fetchContracts } from '../services/contractsService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { VaultDocument } from '../types';
import { CONSTITUTION_DOCUMENT_TYPES, DOCUMENT_CATEGORIES, isAccountingDocument, isDeclarationType } from '../../../api/src/domains';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';
import {
  DOCUMENT_FILE_ACCEPT, DOCUMENT_STATUS_LABELS, DOCUMENT_STATUS_TONES, buildDocumentEntries,
  companyDocuments, documentExpiryText, documentTitle, fileSizeText, findDocumentTypeInfo,
  validateDocumentFile,
} from '../utils/vault';
import { DocumentFormDialog, type DocumentFormTarget } from './DocumentFormDialog';
import { FilePreviewButton } from './AttachmentPreviewDialog';
import { CompactTable } from './ListView';
import { LoadError, LoadingBlock } from './LoadStates';
import { Pill, type PillTone } from './Pill';

interface DocumentationRow {
  type: string;
  title: string;
  category: string;
  holder?: string;
  document?: VaultDocument;
  constitution?: boolean;
}

type DocumentSection = 'qualification' | 'registry' | 'corporate' | 'accounting' | 'bankruptcy' | 'contracts' | 'supplier';

const sectionLabels: Record<DocumentSection, string> = {
  qualification: 'Documentos de habilitação',
  registry: 'Documentos de habilitação',
  corporate: DOCUMENT_CATEGORIES.corporate,
  accounting: DOCUMENT_CATEGORIES.financial,
  bankruptcy: 'Certidão de falência',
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

export function DocumentationFilesTab({ declarations = false, section = 'registry', year }: {
  declarations?: boolean; section?: DocumentSection; year?: number;
}) {
  const documents = useVaultDocuments();
  const lists = useDomainLists();
  const qualification = section === 'qualification' && !declarations;
  const people = useVaultPeople(qualification);
  const opener = useOpenVaultDocument();
  const signature = useRecordDeclarationSignature();
  const remove = useDeleteVaultDocument();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [form, setForm] = useState<DocumentFormTarget | null>(null);
  const [constitutionOpen, setConstitutionOpen] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const attachmentInput = useRef<HTMLInputElement>(null);
  const attachmentType = useRef<string | null>(null);
  const allTypes = lists.data?.documentTypes;
  const types = allTypes?.filter((type) => {
    if (qualification) return !isDeclarationType(type.id) && type.category !== DOCUMENT_CATEGORIES.proposal;
    if (type.owner !== 'EMPRESA') return false;
    if (declarations) return isDeclarationType(type.id);
    switch (section) {
      case 'qualification':
      case 'registry': return type.category === DOCUMENT_CATEGORIES.company || type.id === 'OUTRO_EMPRESA';
      case 'corporate': return type.category === DOCUMENT_CATEGORIES.corporate;
      case 'accounting': return isAccountingDocument(type);
      case 'bankruptcy': return type.id === 'CERTIDAO_FALENCIA';
      case 'contracts': return type.category === DOCUMENT_CATEGORIES.technical;
      case 'supplier': return type.id === 'FICHA_CADASTRAL_FORNECEDOR';
    }
  });
  const storageAvailable = documents.data?.storageAvailable === true;
  const canAttach = storageAvailable && (section !== 'accounting' || year !== undefined);
  const typeIds = new Set(types?.map(({ id }) => id));
  const allFiles = qualification ? documents.data?.items ?? [] : companyDocuments(documents.data?.items);
  const files = allFiles.filter((document) => typeIds.has(document.type)
    && (section !== 'accounting' || (document.accountingYear ?? undefined) === year));
  const constitutionFiles = files.filter((document) => CONSTITUTION_DOCUMENT_TYPES.includes(document.type));
  const regularFiles = files.filter((document) => !CONSTITUTION_DOCUMENT_TYPES.includes(document.type));
  const previousEvidence = files.filter(({ type, supersededAt }) =>
    supersededAt && (type === 'ATESTADO_CAPACIDADE' || type === 'CONTRATO_ATESTADO'));
  const previousIds = new Set(previousEvidence.map(({ id }) => id));
  const entries = declarations
    ? [...regularFiles].sort((a, b) => Number(Boolean(a.supersededAt)) - Number(Boolean(b.supersededAt)) || b.id - a.id)
      .map((document) => ({ document, history: [] }))
    : [...buildDocumentEntries(regularFiles.filter(({ id }) => !previousIds.has(id)), types),
      ...previousEvidence.map((document) => ({ document, history: [] }))];
  const selectedEntry = entries.find(({ document }) => document.id === selectedId);
  const selected = selectedEntry?.document;
  const peopleById = new Map(people.data?.items.map(({ id, name }) => [id, name]));
  const holderOf = (document: VaultDocument) => document.personId === null ? undefined : peopleById.get(document.personId);
  const titleOf = (document: VaultDocument) => {
    const title = documentTitle(document, types);
    return document.type === 'ATESTADO_CAPACIDADE' || document.type === 'CONTRATO_ATESTADO'
      ? title + ' · ' + (document.description || document.fileName)
      : title;
  };
  const query = normalizeSearchText(search);
  const withAttachment = new Set(entries.filter(({ document }) => document.current && !document.supersededAt)
    .map(({ document }) => document.type));
  const rows: DocumentationRow[] = entries.map(({ document }) => ({
    type: document.type, title: titleOf(document), document,
    holder: qualification ? holderOf(document) : undefined,
    category: findDocumentTypeInfo(types, document.type)?.category
      ?? (document.personId !== null ? 'Documentos pessoais' : 'Outros documentos'),
  }));
  for (const type of types ?? []) {
    if (type.legacy || type.descriptionRequired || withAttachment.has(type.id) || CONSTITUTION_DOCUMENT_TYPES.includes(type.id)
      || (qualification && (type.owner !== 'EMPRESA' || (type.category !== DOCUMENT_CATEGORIES.company && type.id !== 'OUTRO_EMPRESA')))
      || (section === 'accounting' && year === undefined)) continue;
    rows.push({ type: type.id, title: type.name, category: type.category ?? 'Outros documentos' });
  }
  if ((section === 'corporate' || (qualification && constitutionFiles.length > 0)) && types?.length) rows.push({
    type: 'CONTRATO_SOCIAL', title: constitutionTitle, category: DOCUMENT_CATEGORIES.corporate, constitution: true,
  });
  rows.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const categories = [...new Set(rows.map((row) => row.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const visible = rows.filter((row) =>
    (!category || row.category === category) &&
    normalizeSearchText([row.title, row.category, row.holder, row.document?.fileName, row.document?.description, row.document?.accountingYear,
      ...(row.constitution ? constitutionFiles.flatMap(({ fileName, description }) => [fileName, description]) : []),
    ].filter(Boolean).join(' ')).includes(query),
  );
  const visibleFiles = visible.filter((row) => row.document).length
    + (visible.some((row) => row.constitution) ? constitutionFiles.length : 0);
  const totalFiles = entries.length + constitutionFiles.length;
  const label = declarations ? 'Declarações' : sectionLabels[section];
  const openForm = (target: DocumentFormTarget) => {
    setSelectedId(null);
    setConstitutionOpen(false);
    setForm(target);
  };

  function chooseAttachment(type: string) {
    if (!canAttach || !attachmentInput.current) return;
    setAttachmentError(null);
    attachmentType.current = type;
    attachmentInput.current.value = '';
    attachmentInput.current.click();
  }

  function attachFile(event: ChangeEvent<HTMLInputElement>) {
    const type = attachmentType.current;
    attachmentType.current = null;
    const file = event.currentTarget.files?.[0];
    if (!type || !file) return;
    const error = validateDocumentFile(file);
    if (error) {
      setAttachmentError(error);
      return;
    }
    openForm({ mode: 'create', owner: 'EMPRESA', type, declaration: declarations, file, accountingYear: year });
  }

  async function removeFile(document: VaultDocument) {
    if (!await confirm({
      title: 'Excluir arquivo?', message: document.fileName + ' será apagado.',
      confirmLabel: 'Excluir', variant: 'danger',
    })) return;
    remove.mutate(document.id, { onSuccess: () => setSelectedId(null) });
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3" aria-label={label}>
      <input type="file" ref={attachmentInput} accept={DOCUMENT_FILE_ACCEPT} hidden onChange={attachFile} />
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <Input type="search" aria-label={declarations ? 'Buscar declaração' : 'Buscar documento'} placeholder={declarations ? 'Buscar declaração' : 'Buscar documento'}
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        {!declarations && <Select aria-label="Categoria" className="w-auto max-w-full" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Todas as categorias</option>
          {categories.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>}
        {section !== 'supplier' && <Button type="button" icon={<Plus size={16} aria-hidden="true" />} disabled={!canAttach || !types?.some((type) => !type.legacy && type.owner === 'EMPRESA')}
          onClick={() => openForm({ mode: 'create', owner: 'EMPRESA', declaration: declarations, accountingYear: year })}>
          {declarations ? 'Adicionar declaração' : 'Adicionar documento'}
        </Button>}
      </div>
      {lists.isError && <LoadError title="Não foi possível carregar os tipos de documento" message={lists.error.message}
        onRetry={() => void lists.refetch()} retrying={lists.isFetching} />}
      {documents.data && !storageAvailable && <InfoBanner variant="warn">O envio e a abertura de arquivos estão indisponíveis agora.</InfoBanner>}
      {qualification && people.isError && <LoadError title="Não foi possível carregar os nomes dos titulares"
        message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />}
      {attachmentError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{attachmentError}</p>}
      {documents.isPending || (lists.isPending && rows.length === 0) ? <LoadingBlock label={'Carregando ' + label.toLowerCase() + '…'} /> : documents.isError && !documents.data ? (
        <LoadError message={documents.error.message} onRetry={() => void documents.refetch()} retrying={documents.isFetching} />
      ) : visible.length === 0 ? (
        <p role="status" className="rounded-xl border border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {rows.length ? 'Nenhum resultado para os filtros selecionados.' : 'Nenhum tipo de documento disponível.'}
        </p>
      ) : (
        <CompactTable scrollRows label={label} items={visible} getKey={(row) => row.document?.id ?? row.type}
          rowAction={{
            enabled: (row) => Boolean(row.constitution || row.document) || canAttach,
            label: (row) => row.document || row.constitution ? row.title : 'Anexar ' + row.title,
            run: (row) => {
              if (row.constitution) {
                remove.reset();
                setConstitutionOpen(true);
                return;
              }
              if (!row.document) {
                chooseAttachment(row.type);
                return;
              }
              signature.reset();
              remove.reset();
              setSelectedId(row.document.id);
            },
          }}
          columns={[
            { key: 'title', label: declarations ? 'Declaração' : 'Documento', render: (row) => <div className="min-w-0 break-words">
              {row.title}
              {(row.holder || row.document?.accountingYear) && <p className="text-xs text-slate-500">
                {[row.holder, row.document?.accountingYear].filter(Boolean).join(' · ')}
              </p>}
            </div> },
            ...(!declarations ? [{ key: 'category', label: 'Categoria', render: (row: DocumentationRow) => row.category }] : []),
            { key: 'status', label: 'Situação', render: ({ document, constitution }) => {
              if (constitution && constitutionFiles.length) {
                return <Pill tone="muted">{constitutionFiles.length} {constitutionFiles.length === 1 ? 'arquivo' : 'arquivos'}</Pill>;
              }
              if (!document) return <Pill tone="muted">Sem arquivo</Pill>;
              const state = standing(document, declarations);
              return <Pill tone={state.tone}>{state.label}</Pill>;
            } },
            { key: 'validUntil', label: 'Prazo', render: ({ document }) => document?.reviewOn
              ? 'Revisar em ' + formatIsoDate(document.reviewOn) : formatIsoDate(document?.validUntil) },
            ...(declarations ? [{ key: 'signedAt', label: 'Registro de assinatura',
              render: ({ document }: DocumentationRow) => formatIsoDateTime(document?.signatureConfirmedAt) }] : []),
            { key: 'updatedAt', label: 'Atualizado em', render: ({ document }) => formatIsoDateTime(document?.updatedAt) },
            { key: 'file', label: 'Arquivo', render: ({ document, type, title, constitution }) => constitution ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => {
                remove.reset();
                setConstitutionOpen(true);
              }}>Ver arquivos</Button>
            ) : document ? (
              <FilePreviewButton filename={document.fileName} disabled={!storageAvailable} onClick={() => opener.open(document)} />
            ) : (
              <Button type="button" variant="secondary" size="sm" aria-label={'Anexar ' + title} disabled={!canAttach}
                onClick={() => chooseAttachment(type)} icon={<Paperclip size={14} aria-hidden="true" />}>Anexar</Button>
            ) },
          ]} />
      )}
      {totalFiles > 0 && <p aria-live="polite" className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
        {visibleFiles} de {totalFiles} {declarations ? 'declarações anexadas' : 'documentos anexados'}
      </p>}
      {selected && <Dialog open title={titleOf(selected)} onClose={() => setSelectedId(null)} size="card">
        <div className="grid gap-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="text-slate-500">Arquivo</dt><dd className="break-all">{selected.fileName} · {fileSizeText(selected.fileSize)}</dd></div>
            {qualification && holderOf(selected) && <div><dt className="text-slate-500">Titular</dt><dd>{holderOf(selected)}</dd></div>}
            <div><dt className="text-slate-500">Situação</dt><dd>{standing(selected, declarations).label}</dd></div>
            {declarations && <div><dt className="text-slate-500">Registro de assinatura</dt><dd>{formatIsoDateTime(selected.signatureConfirmedAt)}</dd></div>}
            <div><dt className="text-slate-500">Validade</dt><dd>{documentExpiryText(selected)}</dd></div>
            {selected.reviewOn && <div><dt className="text-slate-500">Revisão interna</dt><dd>{formatIsoDate(selected.reviewOn)}</dd></div>}
            <div><dt className="text-slate-500">Atualizado em</dt><dd>{formatIsoDateTime(selected.updatedAt)}</dd></div>
          </dl>
          {selected.type === 'ATESTADO_CAPACIDADE' && <TechnicalEvidence key={selected.id}
            certificate={selected} opener={opener} storageAvailable={storageAvailable}
            contracts={files.filter((file) => file.type === 'CONTRATO_ATESTADO' && (selected.supersededAt || !file.supersededAt))}
            publicKeys={(documents.data?.publicTechnicalEvidence ?? [])
              .filter(({ certificateId }) => certificateId === selected.id).map(({ contractKey }) => contractKey)}
            linkedIds={(documents.data?.technicalEvidence ?? [])
              .filter(({ certificateId }) => certificateId === selected.id).map(({ contractId }) => contractId)} />}
          {selectedEntry.history.length > 0 && <div>
            <p className="mb-2 font-medium">Arquivos anteriores</p>
            <ul className="grid gap-2">
              {selectedEntry.history.map((document) => <li key={document.id} className="flex items-center justify-between gap-2">
                <span className="break-all">{document.fileName} · {formatIsoDate(document.issuedOn ?? document.createdAt)}</span>
                <div className="flex gap-2">
                  <FilePreviewButton filename={document.fileName} disabled={!storageAvailable} onClick={() => opener.open(document)} />
                  <Button type="button" size="sm" variant="ghost" disabled={remove.isPending} onClick={() => void removeFile(document)}>Excluir</Button>
                </div>
              </li>)}
            </ul>
          </div>}
          {(signature.error || remove.error) && <p role="alert" className="text-red-700 dark:text-red-300">{(signature.error ?? remove.error)?.message}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {!selected.supersededAt && <Button type="button" variant="secondary" disabled={!findDocumentTypeInfo(types, selected.type)}
              onClick={() => openForm({ mode: 'edit', document: selected })}>{declarations ? 'Editar ou trocar via' : 'Editar ou trocar arquivo'}</Button>}
            {declarations && !selected.supersededAt && <Button type="button" variant="secondary" disabled={signature.isPending}
              onClick={() => signature.mutate({ id: selected.id, signed: !selected.signatureConfirmedAt })}>
              {selected.signatureConfirmedAt ? 'Desfazer registro' : 'Marcar como assinada'}
            </Button>}
            <Button type="button" variant="danger" disabled={remove.isPending} onClick={() => void removeFile(selected)}>Excluir</Button>
            <FilePreviewButton filename={selected.fileName} disabled={!storageAvailable} onClick={() => opener.open(selected)} />
          </div>
        </div>
      </Dialog>}
      {constitutionOpen && <Dialog portal open title={constitutionTitle} onClose={() => setConstitutionOpen(false)} size="card">
        <div className="grid gap-3 text-sm">
          {constitutionFiles.length === 0 && <p className="text-slate-500">Nenhum arquivo anexado.</p>}
          {constitutionFiles.map((document) => <div key={document.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-700">
            <div className="min-w-0 flex-1 break-words">
              <p>{documentTitle(document, types)}</p>
              <p className="text-xs text-slate-500">{document.fileName}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <FilePreviewButton filename={document.fileName} disabled={!storageAvailable} onClick={() => opener.open(document)} />
              {document.current && !document.supersededAt && <Button type="button" size="sm" variant="ghost"
                onClick={() => openForm({ mode: 'edit', document })}>Editar</Button>}
              <Button type="button" size="sm" variant="ghost" disabled={remove.isPending}
                onClick={() => void removeFile(document)}>Excluir</Button>
            </div>
          </div>)}
          {remove.error && <p role="alert" className="text-red-700 dark:text-red-300">
            {remove.error.message}
          </p>}
          <div className="flex flex-wrap gap-2">
            {(types ?? []).filter((type) => CONSTITUTION_DOCUMENT_TYPES.includes(type.id) && !type.legacy)
              .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR')).map((type) => (
                <Button key={type.id} type="button" variant="secondary" size="sm" disabled={!canAttach}
                  onClick={() => chooseAttachment(type.id)}>Anexar {type.name}</Button>
              ))}
          </div>
        </div>
      </Dialog>}
      <DocumentFormDialog target={form}
        types={qualification && form?.mode === 'create' && !form.type
          ? types?.filter(({ category, id }) => category === DOCUMENT_CATEGORIES.company || id === 'OUTRO_EMPRESA') : types}
        people={people.data?.items ?? []} storageAvailable={storageAvailable}
        companyCnpj={documents.data?.companyCnpj} accountingYears={documents.data?.accountingYears} onClose={() => {
          const type = form?.mode === 'edit' ? form.document.type : form?.type;
          if (type && CONSTITUTION_DOCUMENT_TYPES.includes(type)) setConstitutionOpen(true);
          setForm(null);
        }} />
      {opener.preview}
    </section>
  );
}
