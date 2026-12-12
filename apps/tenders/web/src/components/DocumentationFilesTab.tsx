import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useConfirm } from '@ui/context/ConfirmContext';
import { normalizeSearchText } from '@ui/utils/text';
import { useDomainLists } from '../hooks/useDomainLists';
import { useDeleteVaultDocument, useOpenVaultDocument, useRecordDeclarationSignature, useVaultDocuments } from '../hooks/useVault';
import type { VaultDocument } from '../types';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';
import {
  DECLARATION_DOCUMENT_TYPE, DOCUMENT_STATUS_LABELS, DOCUMENT_STATUS_TONES, buildDocumentEntries,
  companyDocuments, documentExpiryText, documentTitle, fileSizeText, findDocumentTypeInfo,
} from '../utils/vault';
import { DocumentFormDialog, type DocumentFormTarget } from './DocumentFormDialog';
import { CompactTable } from './ListView';
import { LoadError, LoadingBlock } from './LoadStates';
import { Pill, type PillTone } from './Pill';

const CATEGORIES: Record<string, string> = {
  CONTRATO_SOCIAL: 'Habilitação jurídica e cadastro', CARTAO_CNPJ: 'Habilitação jurídica e cadastro',
  CERTIDAO_FEDERAL: 'Regularidade fiscal e trabalhista', CERTIDAO_ESTADUAL: 'Regularidade fiscal e trabalhista',
  CERTIDAO_MUNICIPAL: 'Regularidade fiscal e trabalhista', CERTIDAO_FGTS: 'Regularidade fiscal e trabalhista',
  CERTIDAO_TRABALHISTA: 'Regularidade fiscal e trabalhista', CERTIDAO_FALENCIA: 'Qualificação econômico-financeira',
  BALANCO_PATRIMONIAL: 'Qualificação econômico-financeira', REGISTRO_CONSELHO: 'Qualificação técnica',
  ATESTADO_CAPACIDADE: 'Qualificação técnica',
};

function categoryOf(document: VaultDocument) {
  return CATEGORIES[document.type] ?? 'Outros documentos';
}

function standing(document: VaultDocument, declarations: boolean): { label: string; tone: PillTone } {
  if (declarations) {
    if (document.supersededAt) return { label: 'Via anterior', tone: 'muted' };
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

export function DocumentationFilesTab({ declarations = false, onContinue }: { declarations?: boolean; onContinue?: () => void }) {
  const documents = useVaultDocuments();
  const lists = useDomainLists();
  const opener = useOpenVaultDocument();
  const signature = useRecordDeclarationSignature();
  const remove = useDeleteVaultDocument();
  const confirm = useConfirm();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [form, setForm] = useState<DocumentFormTarget | null>(null);
  const allTypes = lists.data?.documentTypes;
  const types = allTypes?.filter((type) => (type.id === DECLARATION_DOCUMENT_TYPE) === declarations);
  const storageAvailable = documents.data?.storageAvailable === true;
  const files = companyDocuments(documents.data?.items).filter((document) => (document.type === DECLARATION_DOCUMENT_TYPE) === declarations);
  const entries = declarations
    ? [...files].sort((a, b) => Number(Boolean(a.supersededAt)) - Number(Boolean(b.supersededAt)) || b.id - a.id)
      .map((document) => ({ document, history: [] }))
    : buildDocumentEntries(files, types);
  const selectedEntry = entries.find(({ document }) => document.id === selectedId);
  const selected = selectedEntry?.document;
  const titleOf = (document: VaultDocument) => documentTitle(document, types);
  const query = normalizeSearchText(search);
  const categories = [...new Set(entries.map(({ document }) => categoryOf(document)))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const statuses = declarations
    ? ['Pendente', 'Assinatura registrada', 'Via anterior']
    : ['Válido', 'Vencendo', 'Vencido', 'Revisar em breve', 'Revisão atrasada', 'Revisão programada', 'Sem validade'];
  const visible = entries.filter(({ document }) =>
    (!category || categoryOf(document) === category) && (!status || standing(document, declarations).label === status) &&
    normalizeSearchText([titleOf(document), document.fileName, document.description].filter(Boolean).join(' ')).includes(query),
  );
  const label = declarations ? 'Declarações' : 'Documentos de habilitação';
  const openForm = (target: DocumentFormTarget) => {
    setSelectedId(null);
    setForm(target);
  };

  async function removeFile(document: VaultDocument) {
    if (!await confirm({
      title: 'Excluir arquivo?', message: document.fileName + ' será apagado.',
      confirmLabel: 'Excluir', variant: 'danger',
    })) return;
    remove.mutate(document.id, { onSuccess: () => setSelectedId(null) });
  }

  return (
    <section className="grid min-w-0 gap-3" aria-label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <Input type="search" aria-label={declarations ? 'Buscar declaração' : 'Buscar documento'} placeholder={declarations ? 'Buscar declaração' : 'Buscar documento'}
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        {!declarations && <Select aria-label="Categoria" className="w-auto max-w-full" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">Todas as categorias</option>
          {categories.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>}
        <Button type="button" icon={<Plus size={16} aria-hidden="true" />} disabled={!storageAvailable || !types?.length}
          onClick={() => openForm({ mode: 'create', owner: 'EMPRESA', ...(declarations ? { type: DECLARATION_DOCUMENT_TYPE } : {}) })}>
          {declarations ? 'Adicionar declaração' : 'Adicionar documento'}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por situação">
        {['', ...statuses].map((value) => <Button key={value} type="button" size="sm" variant={status === value ? 'primary' : 'secondary'}
          aria-pressed={status === value} onClick={() => setStatus(value)}>{value || 'Todos'}</Button>)}
      </div>
      {lists.isError && <LoadError title="Não foi possível carregar os tipos de documento" message={lists.error.message}
        onRetry={() => void lists.refetch()} retrying={lists.isFetching} />}
      {documents.data && !storageAvailable && <InfoBanner variant="warn">O envio e a abertura de arquivos estão indisponíveis agora.</InfoBanner>}
      {opener.error && !selected && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{opener.error.message}</p>}
      {documents.isPending ? <LoadingBlock label={'Carregando ' + label.toLowerCase() + '…'} /> : documents.isError && !documents.data ? (
        <LoadError message={documents.error.message} onRetry={() => void documents.refetch()} retrying={documents.isFetching} />
      ) : visible.length === 0 ? (
        <p role="status" className="rounded-xl border border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {entries.length ? 'Nenhum arquivo para os filtros selecionados.' : declarations ? 'Nenhuma declaração anexada.' : 'Nenhum documento de habilitação guardado.'}
        </p>
      ) : (
        <CompactTable label={label} items={visible.map(({ document }) => document)} getKey={(document) => document.id}
          rowAction={{ label: titleOf, run: (document) => { signature.reset(); remove.reset(); setSelectedId(document.id); } }}
          columns={[
            { key: 'title', label: declarations ? 'Declaração' : 'Documento', render: (document) => titleOf(document) },
            ...(!declarations ? [{ key: 'category', label: 'Categoria', render: categoryOf }] : []),
            { key: 'status', label: 'Situação', render: (document) => {
              const state = standing(document, declarations);
              return <Pill tone={state.tone}>{state.label}</Pill>;
            } },
            !declarations
              ? { key: 'validUntil', label: 'Prazo', render: (document) => document.reviewOn
                ? 'Revisar em ' + formatIsoDate(document.reviewOn) : document.validUntil ? formatIsoDate(document.validUntil) : '—' }
              : { key: 'signedAt', label: 'Registro de assinatura', render: (document) => formatIsoDateTime(document.signatureConfirmedAt) },
            { key: 'updatedAt', label: 'Atualizado em', render: (document) => formatIsoDateTime(document.updatedAt) },
            { key: 'file', label: 'Arquivo', render: (document) =>
              <Button type="button" variant="secondary" size="sm" disabled={!storageAvailable || opener.isOpening}
                onClick={() => opener.open(document.id)} icon={<Download size={14} aria-hidden="true" />}>Abrir</Button> },
          ]} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span aria-live="polite">{visible.length} de {entries.length} {declarations ? 'declarações' : 'documentos'}</span>
        {onContinue && <Button type="button" variant="secondary" onClick={onContinue}>Continuar para declarações</Button>}
      </div>
      {selected && <Dialog open title={titleOf(selected)} onClose={() => setSelectedId(null)} size="card">
        <div className="grid gap-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="text-slate-500">Arquivo</dt><dd className="break-all">{selected.fileName} · {fileSizeText(selected.fileSize)}</dd></div>
            <div><dt className="text-slate-500">Situação</dt><dd>{standing(selected, declarations).label}</dd></div>
            {declarations ? <div><dt className="text-slate-500">Registro de assinatura</dt><dd>{formatIsoDateTime(selected.signatureConfirmedAt)}</dd></div>
              : <div><dt className="text-slate-500">Validade</dt><dd>{documentExpiryText(selected)}</dd></div>}
            {selected.reviewOn && <div><dt className="text-slate-500">Revisão interna</dt><dd>{formatIsoDate(selected.reviewOn)}</dd></div>}
            <div><dt className="text-slate-500">Atualizado em</dt><dd>{formatIsoDateTime(selected.updatedAt)}</dd></div>
          </dl>
          {selectedEntry.history.length > 0 && <div>
            <p className="mb-2 font-medium">Arquivos anteriores</p>
            <ul className="grid gap-2">
              {selectedEntry.history.map((document) => <li key={document.id} className="flex items-center justify-between gap-2">
                <span className="break-all">{document.fileName} · {formatIsoDate(document.issuedOn ?? document.createdAt)}</span>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="secondary" disabled={!storageAvailable || opener.isOpening} onClick={() => opener.open(document.id)}>Abrir</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={remove.isPending} onClick={() => void removeFile(document)}>Excluir</Button>
                </div>
              </li>)}
            </ul>
          </div>}
          {(opener.error || signature.error || remove.error) && <p role="alert" className="text-red-700 dark:text-red-300">{(opener.error ?? signature.error ?? remove.error)?.message}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {!selected.supersededAt && <Button type="button" variant="secondary" disabled={!findDocumentTypeInfo(types, selected.type)}
              onClick={() => openForm({ mode: 'edit', document: selected })}>{declarations ? 'Editar ou trocar via' : 'Editar ou trocar arquivo'}</Button>}
            {declarations && !selected.supersededAt && <Button type="button" variant="secondary" disabled={signature.isPending}
              onClick={() => signature.mutate({ id: selected.id, signed: !selected.signatureConfirmedAt })}>
              {selected.signatureConfirmedAt ? 'Desfazer registro' : 'Marcar como assinada'}
            </Button>}
            <Button type="button" variant="danger" disabled={remove.isPending} onClick={() => void removeFile(selected)}>Excluir</Button>
            <Button type="button" disabled={!storageAvailable || opener.isOpening} onClick={() => opener.open(selected.id)}>Abrir arquivo</Button>
          </div>
        </div>
      </Dialog>}
      <DocumentFormDialog target={form} types={types} people={[]} storageAvailable={storageAvailable}
        companyCnpj={documents.data?.companyCnpj} onClose={() => setForm(null)} />
    </section>
  );
}
