import { TabPanel, Tabs } from '../components/Tabs';
import { DocumentationFilesTab, type DocumentFilesActions } from '../components/DocumentationFilesTab';
import type { ProposalGuard } from '../components/ProposalDraftsTab';
import { DocumentContext } from '../components/documents/DocumentContext';
import { DocumentsToolbar } from '../components/documents/DocumentsToolbar';
import { activeDocumentTab, documentTabs, documentTabSearch } from '../utils/documentTabs';
import { DOCUMENT_PAGES, DOCUMENT_PAGE_NAMES, findDocumentType, type DocumentGroup } from '../../../api/src/domains';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useDocumentTypes } from '../hooks/useDocumentTypes';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Copy, Loader2, Plus, Star, X, FilePenLine, Eye, FileCheck } from 'lucide-react';
import { DocumentIconButton } from '../components/DocumentIconButton';
import { Button } from '@ui/components/button';
import { focusRow, rowActionProps } from '../components/listActions';
import { NewDocument } from '../components/documents/NewDocument';
import { fetchProposalNotices } from '../services/proposalDraftService';
import { tendersSummaryRequest } from '../services/tendersApi';
import { tendersQueryKeys } from '../services/queryKeys';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { useCompanyLogo, useCompanyProfile } from '../hooks/useCompanyProfile';
import { usePreparation } from '../hooks/usePreparation';
import { useVaultDocuments, useVaultPeople } from '../hooks/useVault';
import { fetchTenderDownload } from '../services/tendersApi';
import { formatIsoDateTime } from '../utils/dates';
import { LoadingBlock, LoadError } from '../components/LoadStates';
import {
  noPaper,
  emptySettings,
  fresh,
  listItems,
  message,
  newWriting,
  openItem,
  path,
  saveItem,
  settingsId,
  type Item,
  type StudioSettings,
  type Summary,
} from '../components/documents/studio';

import Session, { Overlay, type Resources } from '../components/documents/Session';
import { Preview } from '../components/documents/Preview';
import '../components/documents/documents.css';

/** A pausa na digitação antes de a busca da barra ir ao servidor. */
const SEARCH_DELAY_MS = 300;

type Mode = 'document' | 'template' | 'letterhead';
export default function DocumentsScreen({ mode = 'document' }: { mode?: Mode }) {
  const access = useTenderAccess(true).data;
  const [params, setParams] = useSearchParams();
  const proposalGuard = useRef<ProposalGuard>(null);
  const documentTypes = useDocumentTypes();
  if (!access) return null;
  const account = access.account.id;
  if (mode !== 'document') return <Library key={account + mode} account={account} mode={mode} />;
  const group = activeDocumentTab(params, documentTypes);
  return (
    <section className="grid min-w-0 gap-3">
      <h1 className="text-2xl font-bold tracking-tight">Documentos</h1>
      <div className="min-w-0">
        <Tabs label="Documentos" tabs={documentTabs} active={group} idPrefix="documents"
          onChange={async tab => {
            if (tab === group || (proposalGuard.current && !await proposalGuard.current.canLeave())) return;
            setParams(documentTabSearch(params, tab));
          }} />
        <TabPanel idPrefix="documents" tabId={group}>
          <Library key={account + group} account={account} mode={mode} group={group} proposalGuard={proposalGuard}
            canConfigureAi={!!access.permissions.manageProposalAi} />
        </TabPanel>
      </div>
    </section>
  );
}

/**
 * Com um edital escolhido, os documentos da empresa vêm depois do de/para dele, com a barra deles: recolhidos quando a lista
 * já existe, abertos enquanto não há o que comparar. Sem edital, só o conteúdo.
 */
function CompanyFiles({ notice, compared, toolbar, children }: {
  notice: boolean;
  compared: boolean;
  toolbar: ReactNode;
  children: ReactNode;
}) {
  if (!notice) return children;
  return (
    <details className="min-w-0" open={!compared}>
      <summary className="tenders-disclosure text-sm font-medium">
        {compared ? 'Outros documentos da empresa' : 'Documentos da empresa'}
      </summary>
      <div className="mt-2 grid min-w-0 gap-4">{toolbar}{children}</div>
    </details>
  );
}

function Library({ account, mode, group, proposalGuard, canConfigureAi = false }: {
  proposalGuard?: React.RefObject<ProposalGuard | null>;
  account: number;
  mode: Mode;
  group?: DocumentGroup;
  canConfigureAi?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const catalog = useDocumentTypes();
  const [editing, edit] = useState<Item>();
  const [history, showHistory] = useState<Summary>();
  const [preview, view] = useState<{ blob: Blob; row: Summary }>();
  const [error, report] = useState('');
  const [busy, loading] = useState(false);
  const [creating, setCreating] = useState(params.has('novo') || (params.has('variaveis') && !params.has('editar')));
  // "Criar documento" do de/para chega pelo endereço com a tela já aberta.
  const requested = params.has('novo') ? params.toString() : '';
  useEffect(() => {
    if (requested) setCreating(true);
  }, [requested]);
  const location = useLocation();
  const files = useRef<DocumentFilesActions>(null);
  const lastRow = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (editing || preview || history || busy || !lastRow.current) return;
    document.getElementById('studio-' + lastRow.current)?.focus();
    lastRow.current = undefined;
  }, [editing, preview, history, busy]);
  const vault = useVaultDocuments(!!group);
  // Habilitação e Declarações têm uma barra só: a busca dela vale para os documentos do editor e para o acervo.
  const toolbarGroup = group === 'habilitacao' || group === 'declaracoes' ? group : undefined;
  const listKey = account + ':' + (group ?? mode);
  const previous = location.state?.documentList;
  const restored = previous?.key === listKey ? previous : undefined;
  const [page, changePage] = useState<number>(restored?.page ?? 0);
  const [filters, setFilters] = useState<Record<string, string>>(restored?.filters ?? {});
  const [category, setCategory] = useState<string>(restored?.filesFilter?.category ?? '');
  const notice = Number(params.get('edital'));
  const noticeId = group && Number.isSafeInteger(notice) && notice > 0 ? notice : undefined;
  const comparison = usePreparation(account, toolbarGroup ? noticeId : undefined);
  // Enquanto a lista do edital carrega, vale como se existisse: os documentos da empresa não abrem para depois recolher.
  const compared = comparison.data ? comparison.data.analysed || comparison.data.rows.length > 0 : !comparison.isError;
  const linkedIds = compared && comparison.data
    ? new Set(comparison.data.rows.flatMap(row => row.group === 'main' ? row.ids : [])) : undefined;
  const settledSearch = useDebouncedValue((filters.q ?? '').trim(), SEARCH_DELAY_MS);
  const listScope: Record<string, string> = { kind: mode };
  if (group) listScope.group = group;
  if (noticeId) listScope.notice = String(noticeId);
  const queryFilters: Record<string, string> = { ...filters, ...listScope, page: String(page) };
  if (toolbarGroup) {
    if (settledSearch) queryFilters.q = settledSearch;
    else delete queryFilters.q;
  }
  function remember(nextPage: number, nextFilters = filters, nextParams = params, filesFilter = restored?.filesFilter) {
    changePage(nextPage);
    setFilters(nextFilters);
    setParams(nextParams, { replace: true, state: {
      ...location.state, documentList: { key: listKey, page: nextPage, filters: nextFilters, filesFilter },
    } });
  }
  async function chooseNotice(id: string, draft?: string) {
    if (proposalGuard?.current && !await proposalGuard.current.canLeave()) return;
    const next = documentTabSearch(params, group!);
    if (id) next.set('edital', id);
    else next.delete('edital');
    if (draft) next.set('proposta', draft);
    remember(0, filters, next);
  }
  const profile = useCompanyProfile();
  const logo = useCompanyLogo(account);
  const people = useVaultPeople(true);
  const fetchList = (query: Record<string, string>, signal: AbortSignal) =>
    tendersSummaryRequest<Summary[]>(path + '?' + new URLSearchParams(query), signal);
  const grid = useQuery({
    queryKey: ['studio', account, mode, queryFilters] as const,
    queryFn: ({ signal }) => fetchList(queryFilters, signal),
    // Com a barra, as linhas ficam na tela enquanto a busca chega. Nunca as de outro edital ou de outra página.
    placeholderData: (rows, previousQuery) => {
      const before = previousQuery?.queryKey[3];
      return toolbarGroup && before?.notice === queryFilters.notice && before?.page === queryFilters.page ? rows : undefined;
    },
  });
  // Se a aba tem documentos do editor, sem contar a busca e os filtros. Sem nenhum deles, é a mesma consulta da lista.
  const unfilteredQuery = { ...listScope, page: '0' };
  const unfiltered = useQuery({
    queryKey: ['studio', account, mode, unfilteredQuery] as const,
    enabled: !!toolbarGroup,
    queryFn: ({ signal }) => fetchList(unfilteredQuery, signal),
    // Ao trocar de edital, vale a resposta anterior até a nova chegar: a lista e os Filtros não somem no caminho.
    placeholderData: keepPreviousData,
  });
  const list = useQuery({
    queryKey: ['studio', account, 'library'],
    queryFn: async ({ signal }) => {
      const [settings, papers] = await Promise.all([
        listItems(signal, undefined, 'settings'),
        listItems(signal, undefined, 'letterhead'),
      ]);
      return [...settings, ...papers];
    },
  });
  const templates = useQuery({
    queryKey: ['studio', account, 'options'],
    enabled: creating,
    queryFn: ({ signal }) => listItems(signal, undefined, 'template'),
  });
  const notices = useQuery({
    queryKey: ['documentNotices', account],
    enabled: mode === 'document',
    queryFn: ({ signal }) => fetchProposalNotices(signal),
  });
  const versions = useQuery({
    queryKey: ['studio-history', account, history?.id],
    enabled: !!history,
    queryFn: ({ signal }) => listItems(signal, history!.id),
  });
  const items = list.data ?? [];
  const config = items.find((i) => i.id === settingsId);
  const options = useQuery({
    queryKey: ['studio-fields', account, config?.revision],
    enabled: !!config,
    queryFn: () => openItem(settingsId),
  });
  const settings = options.data?.payload.kind === 'settings' ? options.data.payload : emptySettings;
  const resume = params.get('editar');
  useEffect(() => {
    if (!resume) return;
    let active = true;
    openItem(resume).then(
      (item) => {
        if (active && item.kind === mode && !item.final) edit(item);
      },
      (e) => {
        if (active) report(message(e));
      },
    );
    return () => {
      active = false;
    };
  }, [resume, mode]);
  function leave() {
    setCreating(false);
    if (group) remember(page, filters, documentTabSearch(params, group));
    else if (params.size) setParams({}, { replace: true });
  }
  function refresh() {
    void client.invalidateQueries({ queryKey: ['studio', account] });
    void client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
    void client.invalidateQueries({ queryKey: ['preparations', account] });
  }
  async function updateSettings(payload: StudioSettings) {
    try {
      await saveItem({ ...fresh('Configurações', payload), id: settingsId, revision: config?.revision ?? 0 });
      client.setQueryData(['studio-fields', account, (config?.revision ?? 0) + 1], { payload });
      await list.refetch();
    } catch (e) {
      report(message(e));
      throw e;
    }
  }
  async function open(row: Summary, action: 'edit' | 'copy' | 'history' = 'edit') {
    if (busy) return;
    lastRow.current = row.id;
    loading(true);
    report('');
    try {
      if (row.final && action === 'edit') {
        const { blob } = await fetchTenderDownload(path + '/' + row.id + '/pdf');
        view({ blob, row });
        return;
      }
      const item = await openItem(row.id, action === 'history' ? row.revision : undefined);
      showHistory(undefined);
      if (action === 'edit') edit(item);
      else
        edit(
          fresh(
            item.title + ' (cópia)',
            item.payload.kind === 'document'
              ? { ...item.payload, requirementId: undefined, proposalRevision: undefined }
              : item.payload,
          ),
        );
    } catch (e) {
      report(message(e));
    } finally {
      loading(false);
    }
  }
  // Com a barra, a falha da lista do editor aparece no lugar dela, ou acima das linhas que já estavam na tela. O edital,
  // a busca e o acervo continuam.
  const editorFailure = toolbarGroup
    ? grid.error ?? (grid.data?.length || unfiltered.data ? null : unfiltered.error) : null;
  const failure = [profile, people, list, ...(toolbarGroup ? [] : [grid]), options, logo, templates].find((q) => q.isError);
  if (failure)
    return (
      <LoadError
        message={message(failure.error)}
        retrying={failure.isFetching}
        onRetry={() => void failure.refetch()}
      />
    );
  if (!profile.data || !people.data || !list.data || logo.isLoading || options.isLoading)
    return <LoadingBlock label="Carregando documentos…" />;
  const company = profile.data.company;
  const resources: Resources = {
    company,
    account,
    items,
    people: people.data.items,
    settings,
    logo: !!logo.data?.url,
    saveSettings: updateSettings,
    showVariables: params.has('variaveis'),
  };
  const documents = mode === 'document',
    templatesPage = mode === 'template';
  const label = documents ? 'documento' : templatesPage ? 'modelo' : 'timbrado';
  function filter(field: string, value: string) {
    const next = { ...filters };
    if (value) next[field] = value;
    else delete next[field];
    remember(0, next);
  }
  function start() {
    if (!templatesPage) {
      edit(
        fresh('Timbrado de ' + (company.tradeName || company.legalName || 'Empresa'), {
          kind: 'letterhead',
          paper: noPaper,
        }),
      );
      return;
    }
    edit(
      fresh('Novo modelo', newWriting('template', settings.defaultId)),
    );
  }
  const attachment = group === 'habilitacao' && params.get('anexar') === '1';
  const person = attachment ? people.data.items.find(item => item.id === Number(params.get('pessoa'))) : undefined;
  const vaultById = new Map(vault.data?.items.map(file => [file.id, file]));
  const hasEditorDocuments = page > 0 || !!grid.data?.length || !!unfiltered.data?.length;
  // Com a barra, a busca não conta: uma aba sem documentos do editor não ganha uma lista vazia ao digitar.
  const showLibrary = !group || hasEditorDocuments
    || (toolbarGroup ? !!editorFailure : Object.keys(filters).length > 0);
  const toolbar = (show: 'all' | 'notice' | 'documents') => toolbarGroup && (
    <DocumentsToolbar show={show} group={toolbarGroup} notices={notices.data ?? []} noticeId={noticeId}
      onNotice={id => void chooseNotice(id)} filters={filters} onFilter={filter}
      onClearFilters={() => remember(0, filters.q ? { q: filters.q } : {})}
      category={category} onCategory={value => {
        setCategory(value);
        remember(page, filters, params, { category: value });
      }}
      hasEditorDocuments={hasEditorDocuments} onWrite={() => setCreating(true)} onAttach={() => files.current?.create()} />
  );
  return (
    <div className="grid min-w-0 gap-4">
      {group ? <>
        {toolbar(noticeId ? 'notice' : 'all')}
        <DocumentContext group={group} account={account} notices={notices.data ?? []} noticeId={noticeId}
          guard={proposalGuard} choose={chooseNotice} canConfigureAi={canConfigureAi}
          openProposal={() => {
            const next = documentTabSearch(params, 'proposta');
            if (noticeId) next.set('edital', String(noticeId));
            remember(0, filters, next);
          }} />
        {notices.isError && <LoadError message={notices.error.message} onRetry={() => void notices.refetch()} />}
        {attachment && !person && <p role="alert">Pessoa indisponível nesta conta. Confira o cadastro em Dependentes.</p>}
      </> : <div className="ds flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">
          {documents ? 'Documentos' : templatesPage ? 'Modelos de documentos' : 'Timbrados'}
        </h1>
        <div className="flex flex-wrap gap-2">
          <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => start()}>
            Novo {label}
          </Button>
        </div>
      </div>}
      {error && (
        <p role="alert" className="ds-alert">
          {error}
        </p>
      )}
      <CompanyFiles notice={!!toolbarGroup && !!noticeId} compared={compared} toolbar={toolbar('documents')}>
      {showLibrary && <>
      {group && <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold">Documentos do editor</h2>
        {grid.isPlaceholderData && <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando" />}
      </div>}
      {editorFailure && <LoadError message={message(editorFailure)} retrying={grid.isFetching || unfiltered.isFetching}
        onRetry={() => void client.invalidateQueries({ queryKey: ['studio', account, mode] })} />}
      {(!editorFailure || !!grid.data?.length) && <div className="ds grid min-w-0 gap-4">
      {!toolbarGroup && <div className={documents
        ? 'grid grid-cols-2 items-end gap-3 xl:grid-cols-[minmax(0,1fr)_9rem_auto_auto]'
        : 'flex flex-wrap items-end gap-3'}>
        <label className="min-w-0 flex-1 basis-56 max-md:col-span-full">
          Buscar
          <input type="search" value={filters.q ?? ''} placeholder={group ? 'Buscar no editor' : 'Buscar ' + label} onChange={(e) => filter('q', e.target.value)} />
        </label>
        {templatesPage && (
          <label className="w-full sm:w-60">
            Tipo
            <select value={filters.type ?? ''} onChange={(e) => filter('type', e.target.value)}>
              <option value="">Todos</option>
              {(catalog ?? []).filter(t => !t.archived || t.id === filters.type).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {DOCUMENT_PAGE_NAMES[t.page]}
                </option>
              ))}
            </select>
          </label>
        )}
        {templatesPage && (
          <label className="w-full sm:w-52">
            Destino
            <select value={filters.destination ?? ''} onChange={(e) => filter('destination', e.target.value)}>
              <option value="">Todos</option>
              {DOCUMENT_PAGES.map((page) => <option key={page} value={page}>{DOCUMENT_PAGE_NAMES[page]}</option>)}
            </select>
          </label>
        )}
        {documents && (
          <>
            <label>
              Situação
              <select value={filters.status ?? ''} onChange={(e) => filter('status', e.target.value)}>
                <option value="">Todas</option>
                <option value="draft">Rascunho</option>
                <option value="final">Finalizado</option>
              </select>
            </label>
            <label>
              De
              <input type="date" value={filters.from ?? ''} onChange={(e) => filter('from', e.target.value)} />
            </label>
            <label>
              Até
              <input type="date" value={filters.to ?? ''} onChange={(e) => filter('to', e.target.value)} />
            </label>
          </>
        )}
      </div>}
      <div className={'overflow-auto rounded-xl border border-slate-200 bg-white transition-opacity dark:border-slate-700 dark:bg-slate-800'
        + (grid.isPlaceholderData ? ' opacity-60' : '')}>
        <table className="ds-library w-full text-left text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-3">
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-900 dark:text-slate-300">
            <tr>
              <th>Nome</th>
              <th>{mode === 'letterhead' ? 'Padrão' : 'Tipo'}</th>
              {templatesPage && <th>Destino</th>}
              {documents && (
                <>
                  <th>Edital</th>
                  <th>Situação</th>
                </>
              )}
              <th>Atualizado</th>
              <th className="text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {grid.data?.map((row) => (
              <tr
                key={row.id}
                id={'studio-' + row.id}
                className={'border-t border-slate-100 dark:border-slate-700 ' + (busy ? '' : focusRow)}
                {...(!busy && rowActionProps<HTMLTableRowElement>('Abrir ' + row.title, () => void open(row)))}
              >
                <td className="max-w-md break-words font-medium">{row.title}</td>
                <td>
                  {mode === 'letterhead'
                    ? row.id === settings.defaultId
                      ? 'Padrão'
                      : '—'
                    : findDocumentType(catalog, row.documentType)?.name ?? row.customType
                      ?? <span className="ds-badge">A classificar</span>}
                </td>
                {templatesPage && <td>
                  {(() => {
                    const page = findDocumentType(catalog, row.documentType)?.page;
                    return page ? DOCUMENT_PAGE_NAMES[page] : '—';
                  })()}
                </td>}
                {documents && (
                  <>
                    <td>
                      {row.noticeId ? (
                        <Link to={'/editais/' + row.noticeId}>
                          {notices.data?.find((n) => n.id === row.noticeId)?.number ?? row.noticeId}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className={'ds-badge ' + (row.final ? 'done' : '')}>
                        {!row.final ? 'Rascunho' : group === 'declaracoes' && row.documentId && vaultById.has(row.documentId)
                          ? vaultById.get(row.documentId)?.signatureConfirmedAt ? 'Assinatura registrada' : 'Assinatura pendente'
                          : 'Finalizado'}
                      </span>
                    </td>
                  </>
                )}
                <td>{formatIsoDateTime(row.updatedAt)}</td>
                <td>
                  <div className="flex items-center justify-end gap-1">
                    {mode === 'letterhead' && (
                      <DocumentIconButton
                        label="Definir como padrão"
                        tone="neutral"
                        icon={Star}
                        disabled={settings.defaultId === row.id}
                        onClick={() => void updateSettings({ ...settings, defaultId: row.id }).catch(() => undefined)}
                      />
                    )}
                    {group && row.documentId && vaultById.has(row.documentId) && (
                      <DocumentIconButton label={group === 'declaracoes' ? 'Dados e assinatura' : 'Dados do arquivo'}
                        icon={FileCheck} tone="neutral" onClick={() => {
                          const file = row.documentId && vaultById.get(row.documentId);
                          if (file) files.current?.editFile(file);
                        }} />
                    )}
                    <DocumentIconButton
                      label={row.final ? 'Abrir PDF' : 'Editar'}
                      tone={row.final ? 'preview' : 'edit'}
                      icon={row.final ? Eye : FilePenLine}
                      disabled={busy}
                      onClick={() => void open(row)}
                    />
                    <DocumentIconButton
                      label="Duplicar" tone="neutral" icon={Copy} disabled={busy} onClick={() => void open(row, 'copy')}
                    />
                    <DocumentIconButton label="Histórico" tone="neutral" icon={History} onClick={() => { lastRow.current = row.id; showHistory(row); }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!grid.data?.length && (
          <p className="p-6 text-center text-sm">
            {grid.isLoading ? 'Carregando…' : 'Nenhum ' + label + ' encontrado.'}
          </p>
        )}
      </div>
      {(page > 0 || grid.data?.length === 20) && (
        <nav aria-label="Paginação" className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" size="sm" disabled={!page} onClick={() => remember(page - 1)}>
            Anterior
          </Button>
          <span aria-live="polite">Página {page + 1}</span>
          <Button variant="secondary" size="sm" disabled={grid.data?.length !== 20} onClick={() => remember(page + 1)}>
            Próxima
          </Button>
        </nav>
      )}
      </div>}
      </>}
      {group && <>
        {toolbarGroup && showLibrary && <h2 className="text-sm font-semibold">Acervo</h2>}
        <DocumentationFilesTab key={person?.id ?? 'files'} section={group === 'proposta' ? 'proposal' : 'qualification'}
          declarations={group === 'declaracoes'}
          filters={toolbarGroup && { search: filters.q ?? '', category }}
          workspace={{ actions: files, personId: person?.id, noticeId, linkedIds, search: restored?.filesFilter?.search,
            onSearch: search => remember(page, filters, params, { search }), onClose: () => {
            if (attachment) remember(page, filters, documentTabSearch(params, group));
          } }} />
      </>}
      </CompanyFiles>
      <div className="ds contents">
      {creating && templates.data && (
        <NewDocument
          account={account}
          group={params.has('novo') || params.has('variaveis') ? undefined : group}
          people={resources.people}
          params={params}
          modelsList={templates.data}
          papers={items.filter((i) => i.kind === 'letterhead')}
          defaultId={settings.defaultId}
          notices={notices.data ?? []}
          close={leave}
          create={(item) => {
            setCreating(false);
            edit(item);
          }}
        />
      )}
      {history && (
        <Overlay label="Histórico de versões" close={() => showHistory(undefined)}>
          <header className="ds-bar">
            <button onClick={() => showHistory(undefined)}>
              <X size={17} />
              Fechar
            </button>
            <strong>{history.title} · Histórico</strong>
          </header>
          <div className="ds-proof">
            <div className="ds-list">
              {(error || versions.error) && <p role="alert">{error || message(versions.error)}</p>}
              {versions.isLoading && <p>Carregando versões…</p>}
              {versions.data?.map((row) => (
                <div
                  key={row.revision}
                  role="group"
                  className={'ds-entry ' + (busy ? '' : focusRow)}
                  {...(!busy && rowActionProps<HTMLDivElement>(
                    'Abrir versão ' + row.revision + ' como cópia', () => void open(row, 'history'),
                  ))}
                >
                  <strong>Versão {row.revision}</strong>
                  <span>{formatIsoDateTime(row.updatedAt)}</span>
                  <button disabled={busy} onClick={() => open(row, 'history')}>
                    Abrir como cópia
                    <Copy size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </Overlay>
      )}
      {editing && (
        <Session
          key={editing.id}
          initial={editing}
          resources={resources}
          newSession={edit}
          onFinished={(row, blob) => {
            edit(undefined);
            if (group) leave();
            view({ row, blob });
          }}
          close={() => {
            edit(undefined);
            leave();
          }}
          refresh={refresh}
        />
      )}
      {preview && (
        <Preview
          blob={preview.blob}
          title={preview.row.title}
          final
          close={() => view(undefined)}
        />
      )}
      </div>
    </div>
  );
}
