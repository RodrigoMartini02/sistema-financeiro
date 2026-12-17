import { useState, useEffect } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Copy, Plus, Star, X, FilePenLine, Eye } from 'lucide-react';
import { DocumentIconButton } from '../components/DocumentIconButton';
import { Button } from '@ui/components/button';
import { focusRow, rowActionProps } from '../components/listActions';
import { Dialog } from '@ui/components/dialog';
import { types, modelTypes, NewDocument } from '../components/documents/NewDocument';
import { fetchProposalNotices } from '../services/proposalDraftService';
import { tendersSummaryRequest } from '../services/tendersApi';
import { tendersQueryKeys } from '../services/queryKeys';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { useCompanyLogo, useCompanyProfile } from '../hooks/useCompanyProfile';
import { useVaultPeople } from '../hooks/useVault';
import { fetchTenderDownload } from '../services/tendersApi';
import { formatIsoDateTime } from '../utils/dates';
import { LoadingBlock, LoadError } from '../components/LoadStates';
import {
  companyPaper,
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
import { modelBody, models } from '../components/documents/models';

import Session, { Overlay, type Resources } from '../components/documents/Session';
import { Preview } from '../components/documents/Preview';
import '../components/documents/documents.css';

type Mode = 'document' | 'template' | 'letterhead';
export default function DocumentsScreen({ mode = 'document' }: { mode?: Mode }) {
  const access = useTenderAccess(true);
  return access.data ? (
    <Library mode={mode} key={access.data.account.id + mode} account={access.data.account.id} />
  ) : null;
}
function Library({ account, mode }: { account: number; mode: Mode }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [editing, edit] = useState<Item>();
  const [history, showHistory] = useState<Summary>();
  const [preview, view] = useState<{ blob: Blob; row: Summary }>();
  const [error, report] = useState('');
  const [busy, loading] = useState(false);
  const [initial, showInitial] = useState(false);
  const [creating, setCreating] = useState(params.has('novo') || (params.has('variaveis') && !params.has('editar')));
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const profile = useCompanyProfile();
  const logo = useCompanyLogo(account);
  const people = useVaultPeople(true);
  const grid = useQuery({
    queryKey: ['studio', account, mode, filters, page],
    queryFn: ({ signal }) =>
      tendersSummaryRequest<Summary[]>(
        path + '?' + new URLSearchParams({ ...filters, kind: mode, page: String(page) }),
        signal,
      ),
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
  const notice = Number(params.get('edital'));
  const back =
    params.has('preparacao') && Number.isSafeInteger(notice) && notice > 0
      ? '/editais/' +
        notice +
        '/preparacao' +
        (params.has('exigencia') ? '?foco=' + encodeURIComponent(params.get('exigencia')!) : '')
      : '';
  const resume = params.get('editar');
  useEffect(() => {
    if (!resume) return;
    let active = true;
    openItem(resume).then(
      (item) => {
        if (active && item.kind === mode && !item.final && (!back || item.noticeId === notice)) edit(item);
      },
      (e) => {
        if (active) report(message(e));
      },
    );
    return () => {
      active = false;
    };
  }, [resume, mode, notice, back]);
  function leave() {
    if (back) {
      navigate(back, { replace: true });
      return;
    }
    setCreating(false);
    if (params.size) setParams({}, { replace: true });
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
  const failure = [profile, people, list, grid, options, logo, templates].find((q) => q.isError);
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
    setPage(0);
    const next = { ...filters };
    if (value) next[field] = value;
    else delete next[field];
    setFilters(next);
  }
  function start(index?: number) {
    showInitial(false);
    if (documents) {
      setCreating(true);
      return;
    }
    if (!templatesPage) {
      edit(
        fresh('Timbrado de ' + (company.tradeName || company.legalName || 'Empresa'), {
          kind: 'letterhead',
          paper: companyPaper(resources.logo),
        }),
      );
      return;
    }
    edit(
      fresh(index === undefined ? 'Novo modelo' : models[index][0], {
        ...newWriting('template', settings.defaultId, index === undefined ? undefined : modelBody(index)),
        documentType: index === undefined ? undefined : modelTypes[index],
      }),
    );
  }
  return (
    <div className="ds grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">
          {documents ? 'Documentos' : templatesPage ? 'Modelos de documentos' : 'Timbrados'}
        </h1>
        <div className="flex flex-wrap gap-2">
          {templatesPage && <Button variant="secondary" onClick={() => showInitial(true)}>Modelos iniciais</Button>}
          <Button icon={<Plus size={16} aria-hidden="true" />} onClick={() => start()}>
            Novo {label}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="ds-alert">
          {error}
        </p>
      )}
      <div className={documents
        ? 'grid grid-cols-2 items-end gap-3 md:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_12rem_9rem_11rem_auto_auto]'
        : 'flex flex-wrap items-end gap-3'}>
        <label className="min-w-0 flex-1 basis-56 max-md:col-span-full">
          Buscar
          <input type="search" placeholder={'Buscar ' + label} onChange={(e) => filter('q', e.target.value)} />
        </label>
        {mode !== 'letterhead' && (
          <label className={documents ? 'min-w-0' : 'w-full sm:w-60'}>
            Tipo
            <select onChange={(e) => filter('type', e.target.value)}>
              <option value="">Todos</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {documents && (
          <>
            <label>
              Situação
              <select onChange={(e) => filter('status', e.target.value)}>
                <option value="">Todas</option>
                <option value="draft">Rascunho</option>
                <option value="final">Finalizado</option>
              </select>
            </label>
            <label className="max-md:col-span-full">
              Edital
              <select onChange={(e) => filter('notice', e.target.value)}>
                <option value="">Todos</option>
                {notices.data?.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.number ?? n.id} · {n.agency}
                  </option>
                ))}
              </select>
            </label>
            <label>
              De
              <input type="date" onChange={(e) => filter('from', e.target.value)} />
            </label>
            <label>
              Até
              <input type="date" onChange={(e) => filter('to', e.target.value)} />
            </label>
          </>
        )}
      </div>
      <div className="overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <table className="ds-library w-full text-left text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-3">
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-900 dark:text-slate-300">
            <tr>
              <th>Nome</th>
              <th>{mode === 'letterhead' ? 'Padrão' : 'Tipo'}</th>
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
                className={'border-t border-slate-100 dark:border-slate-700 ' + (busy ? '' : focusRow)}
                {...(!busy && rowActionProps<HTMLTableRowElement>('Abrir ' + row.title, () => void open(row)))}
              >
                <td className="max-w-md break-words font-medium">{row.title}</td>
                <td>
                  {mode === 'letterhead'
                    ? row.id === settings.defaultId
                      ? 'Padrão'
                      : '—'
                    : (row.customType ?? types.find((t) => t.id === row.documentType)?.name ?? 'A classificar')}
                </td>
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
                        {row.final ? 'Finalizado' : 'Rascunho'}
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
                    <DocumentIconButton label="Histórico" tone="neutral" icon={History} onClick={() => showHistory(row)} />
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
          <Button variant="secondary" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
            Anterior
          </Button>
          <span aria-live="polite">Página {page + 1}</span>
          <Button variant="secondary" size="sm" disabled={grid.data?.length !== 20} onClick={() => setPage(page + 1)}>
            Próxima
          </Button>
        </nav>
      )}
      {initial && (
        <Dialog open portal title="Modelos iniciais" onClose={() => showInitial(false)}>
          <div className="ds grid">
            {models.map(([name], i) => (
              <button key={name} onClick={() => start(i)}>
                {name}
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {creating && templates.data && (
        <NewDocument
          account={account}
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
            if (back) {
              navigate(back, { replace: true });
              return;
            }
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
  );
}
