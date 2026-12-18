import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Download, FileText, Plus, Sparkles } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { findDocumentType, isDeclarationType } from '../../../api/src/domains';
import type { PreparationView, PreparationCommand } from '../../../api/src/services/preparations';
import type { ProposalSource } from '../../../api/src/services/proposalAnalysisTypes';
import { documentsOrigin } from '../utils/documentTabs';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { useDomainLists } from '../hooks/useDomainLists';
import { useVaultPeople } from '../hooks/useVault';
import { tendersRequest, tendersSummaryRequest } from '../services/tendersApi';
import { tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import { fetchNotice } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import {
  fetchProposalAiSettings,
  fetchProposalAnalysis,
  proposalAiSettingsKey,
  startProposalAnalysis,
} from '../services/proposalDraftService';
import { vaultDocumentFilePath } from '../services/vaultService';
import { formatIsoDateTime } from '../utils/dates';
import { CountdownBadge } from '../components/CountdownBadge';
import { NoticeFilesTab } from '../components/NoticeFilesTab';
import { AttachmentPreviewDialog } from '../components/AttachmentPreviewDialog';
import { DocumentFormDialog, type DocumentFormTarget } from '../components/DocumentFormDialog';
import { RequirementDialog } from '../components/RequirementDialog';
import { PreparationFiles, downloadPreparationFile } from '../components/PreparationFiles';
import { ProposalDraftsTab } from '../components/ProposalDraftsTab';
import { Sanctions } from '../components/Sanctions';
import { LoadError, LoadingBlock } from '../components/LoadStates';

type Row = PreparationView['rows'][number];
type DocumentFormData = { companyCnpj: string | null; accountingYears: number[] };
const link = 'tenders-text-action font-medium text-teal-700 hover:underline dark:text-teal-300';
const panel = 'rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800';
const sources = { text: 'Lido', visual: 'Leitura visual', partial: 'Leitura parcial', unavailable: 'Indisponível' };
export default function PreparationScreen() {
  const access = useTenderAccess(true).data;
  const id = Number(useParams().id);
  if (!access || !Number.isSafeInteger(id) || id <= 0) return <p>Edital inválido.</p>;
  return (
    <Workspace
      key={access.account.id + '-' + id}
      account={access.account.id}
      id={id}
      canConfigure={!!access.permissions.manageProposalAi}
    />
  );
}
function Workspace({ id, account, canConfigure }: { id: number; account: number; canConfigure: boolean }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const origin = documentsOrigin(params);
  const returnState = origin ? location.state : null;
  const client = useQueryClient();
  const [dialog, show] = useState<'edit' | 'files' | 'package' | 'review' | 'official'>();
  const [active, focus] = useState<string>();
  const [preview, view] = useState<{ path: string; title: string }>();
  const [form, setForm] = useState<DocumentFormTarget | null>(null);
  const [downloadError, report] = useState('');
  const [collapsed, fold] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const people = useVaultPeople(!!form);
  const formData = useQuery<DocumentFormData, TendersApiError>({
    queryKey: [...tendersQueryKeys.vault, 'document-form', account],
    enabled: !!form,
    ...tenderForegroundRetry,
    queryFn: ({ signal }) => tendersSummaryRequest<DocumentFormData>('/vault/document-form', signal),
  });
  const lists = useDomainLists();
  const path = '/preparations/' + id;
  const key = ['preparations', account, id];
  const notice = useQuery({ queryKey: tendersQueryKeys.notice(id), queryFn: () => fetchNotice(id) });
  const query = useQuery({
    queryKey: key,
    queryFn: () => tendersRequest<PreparationView>(path),
    retry: false,
    refetchOnMount: 'always',
  });
  const settings = useQuery({
    queryKey: proposalAiSettingsKey(account),
    queryFn: ({ signal }) => fetchProposalAiSettings(signal),
  });
  const provider = settings.data?.preferred ?? settings.data?.configured[0];
  const aiKey = ['tenders', 'proposal-analysis', account, id, provider];
  const analysis = useQuery({
    queryKey: aiKey,
    enabled: !!provider && notice.data?.tracking?.status === 'PARTICIPAR',
    queryFn: ({ signal }) => fetchProposalAnalysis(id, provider!, signal),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 2500 : false),
  });
  const start = useMutation({
    mutationFn: () => startProposalAnalysis(id, provider!),
    onSuccess: (data) => {
      client.setQueryData(aiKey, data);
    },
  });
  const data = query.data;
  const row = data?.rows.find((r) => r.item.id === active);
  const modify = useMutation({
    mutationFn: (command: Omit<PreparationCommand, 'revision'>) =>
      tendersRequest<PreparationView>(path, {
        method: 'POST',
        body: JSON.stringify({ ...command, revision: data!.revision }),
      }),
    onSuccess: async (next, command) => {
      client.setQueryData(key, next);
      void client.invalidateQueries({ queryKey: ['preparations', account, 'board'] });
      show(undefined);
      if (command.action === 'sign') void client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
      if (command.action === 'package') {
        report('');
        try {
          await downloadPreparationFile(path + '/packages/' + next.revision);
        } catch {
          report('Falha ao baixar o pacote. Confira os arquivos e tente novamente.');
        }
      }
    },
    onError: () => void query.refetch(),
  });
  const timestamp = analysis.data?.updatedAt;
  const status = analysis.data?.status;
  useEffect(() => {
    if (status === 'ready' || status === 'running' || status === 'error') {
      void client.invalidateQueries({ queryKey: ['preparations', account, id] });
      void client.invalidateQueries({ queryKey: ['preparations', account, 'board'] });
    }
  }, [status, timestamp, account, id, client]);
  useEffect(() => {
    if (data?.pending && !modify.isPending && !modify.isError) modify.mutate({ action: 'sync' });
  }, [data?.pending, modify.isPending, modify.isError]);
  const area = params.get('area');
  const position = params.get('foco');
  useEffect(() => {
    if (!data) return;
    const target =
      position ??
      data.rows.find((r) =>
        area === 'declaracoes'
          ? r.item.category === 'Declarações'
          : area === 'habilitacao' && r.item.category.includes('jurídica'),
      )?.item.id;
    if (target) {
      const requirement = document.getElementById('requirement-' + target);
      requirement?.scrollIntoView({ block: 'center' });
      if (position) requirement?.focus({ preventScroll: true });
    }
  }, [position, area, !!data]);
  const failure = query.error ?? notice.error;
  if (failure)
    return (
      <LoadError
        message={failure.message}
        onRetry={() => {
          void query.refetch();
          void notice.refetch();
        }}
      />
    );
  if (!data || !notice.data) return <LoadingBlock label="Conferindo documentos…" />;
  const n = notice.data;
  const { state, counts, rows, files: availableFiles } = data;
  const formError = formData.error ?? people.error ?? lists.error;
  const busy = modify.isPending;
  const stages = {
    fetch: 'Obtendo arquivos oficiais…',
    read: 'Lendo edital e anexos…',
    extract: 'Identificando exigências…',
    compare: 'Comparando documentos…',
  };
  const running = start.isPending || status === 'running';
  const ready = state.ready && counts.canFinish && (!analysis.data?.outdated || state.validated);
  const progressLabel = running
    ? 'Em análise'
    : ready
      ? 'Pronta'
      : data.outdated || state.ready
        ? 'Revisão necessária'
        : counts.canFinish
          ? 'Aguardando conferência'
          : data.revision
            ? 'Em preparação'
            : 'Não iniciada';
  const categories = [
    ...new Set(
      rows.map(({ item }) =>
        item.removed ? 'Removidas na reanálise' : item.scope === 'future' ? 'Obrigações futuras' : item.category,
      ),
    ),
  ];
  const price = rows.find((r) => r.item.type === 'PROPOSTA_COMERCIAL' && !r.item.removed);
  const selectedProposal = params.get('exigencia') ?? price?.item.id;
  const proposalItem = rows.find((r) => r.item.id === selectedProposal)?.item;
  const error = modify.error?.message;
  function openSource(source: ProposalSource) {
    if (source.downloadId)
      view({ path: '/notices/' + id + '/files/' + source.downloadId + '/download', title: source.name });
    else show('official');
  }
  function openProposal(target?: string) {
    const next = new URLSearchParams(params);
    next.set('area', 'proposta');
    if (target) next.set('exigencia', target);
    setParams(next, { state: returnState });
  }
  function back() {
    const next = new URLSearchParams();
    if (origin) {
      next.set('origem', 'documentos');
      next.set('aba', origin);
    }
    if (selectedProposal) next.set('foco', selectedProposal);
    setParams(next, { replace: true, state: returnState });
    void query.refetch();
  }
  function upload(r: Row) {
    focus(r.item.id);
    const type = r.item.type && findDocumentType(r.item.type);
    const previous = availableFiles.find((f) => r.ids.includes(f.id) && !f.supersededAt);
    if (previous && (r.status === 'Vencido' || r.status === 'Fora do prazo de emissão'))
      setForm({ mode: 'edit', document: previous });
    else
      setForm({
        mode: 'create',
        originNoticeId: type && (isDeclarationType(type.id) || type.id === 'PROPOSTA_COMERCIAL') ? id : undefined,
        type: r.item.type ?? undefined,
        personId: r.item.personId ?? undefined,
        owner: type ? type.owner : 'EMPRESA',
        declaration: !!type && isDeclarationType(type.id),
        accountingYear: r.item.year ?? undefined,
      });
  }
  function createLink(r: Row) {
    const item = r.item;
    const search = new URLSearchParams({ edital: String(id), preparacao: '1', exigencia: item.id, nome: item.label });
    if (origin) {
      search.set('origem', 'documentos');
      search.set('aba', origin);
    }
    if (item.type) search.set('tipo', item.type);
    if (item.officialModel) {
      search.set('oficial', item.officialModel);
      const source = state.sources.find((s) => s.id === item.source?.evidence.source);
      if (source?.downloadId) search.set('arquivo', source.downloadId);
    }
    if (item.anonymous) search.set('anonimo', '1');
    if (r.draft) search.set('editar', r.draft.id);
    else search.set('novo', '1');
    return '/documentos?' + search;
  }
  const actions = (r: Row) => {
    const { item, status } = r;
    const reference = item.source?.evidence;
    const origin = state.sources.find((s) => s.id === reference?.source);
    const files = availableFiles.filter((f) => r.ids.includes(f.id));
    const needsReview = item.scope === 'evaluate' || !!item.change;
    const enabled = !item.removed && item.scope === 'current';
    const canWrite = r.draft || !item.type || isDeclarationType(item.type) ||
      ['PROCURACAO', 'CREDENCIAMENTO', 'RESPONSAVEL_TECNICO', 'FICHA_CADASTRAL_FORNECEDOR', 'OUTRO_EMPRESA', 'OUTRO_PESSOA'].includes(item.type);
    return (
      <div
        id={'requirement-' + item.id}
        tabIndex={-1}
        key={item.id}
        className={
          'grid min-w-0 gap-2 border-t border-slate-100 px-4 py-3 dark:border-slate-700 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_9rem_minmax(14rem,1fr)] ' +
          (position === item.id ? 'bg-teal-50 dark:bg-teal-950' : '')
        }
      >
        <div className="min-w-0 break-words">
          <p className="font-semibold">{item.label}</p>
          <p className="text-xs text-slate-500 dark:text-slate-300">
            {[
              item.change,
              item.manual ? 'Manual' : item.edited ? 'Ajustada' : '',
              item.phase,
              item.lot && 'Lote ' + item.lot,
              item.due,
              item.condition,
              item.notes,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {files.map((f) => (
            <button
              key={f.id}
              className={link + ' block max-w-full truncate text-xs'}
              onClick={() => view({ path: vaultDocumentFilePath(f.id), title: f.fileName })}
            >
              {f.fileName}
            </button>
          ))}
          {item.officialModel && (
            <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
              Modelo obrigatório · {item.officialModel}
            </p>
          )}
          {item.anonymous && <p className="text-xs">Sem identificação da empresa</p>}
        </div>
        <div className="min-w-0 break-words text-xs">
          {reference ? (
            <>
              <button className={link + ' text-left'} onClick={() => (origin ? openSource(origin) : show('official'))}>
                {[origin?.name || 'Arquivo oficial', item.reference].filter(Boolean).join(' · ')} · p. {reference.page}
              </button>
              <details>
                <summary className="cursor-pointer text-slate-500 dark:text-slate-300">
                  {reference.verified ? 'Ver trecho' : 'Conferir evidência'}
                </summary>
                <blockquote>{reference.excerpt}</blockquote>
              </details>
            </>
          ) : (
            item.reference || 'Manual'
          )}
        </div>
        <div>
          <span
            className={
              'inline-block rounded-md px-2 py-1 text-xs font-medium ' +
              (status === 'Conferido'
                ? 'bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100'
                : status === 'Vencido' || status === 'Proposta desatualizada'
                  ? 'bg-red-100 text-red-900'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200')
            }
          >
            {status}
          </span>
        </div>
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 text-xs">
          {enabled && (
            <>
              {r.ids.length > 0 && (
                <button
                  className={link}
                  onClick={() => {
                    focus(item.id);
                    show('files');
                  }}
                >
                  Visualizar
                </button>
              )}
              {status === 'Assinatura pendente' && (
                <button
                  className={link}
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('Confirma que verificou a assinatura dos arquivos selecionados?'))
                      modify.mutate({ action: 'sign', id: item.id, versions: r.versions });
                  }}
                >
                  Conferir assinatura
                </button>
              )}
              {status === 'Conferido' ? (
                <button
                  className={link}
                  disabled={busy}
                  onClick={() => modify.mutate({ action: 'reopen', id: item.id })}
                >
                  Reabrir
                </button>
              ) : (
                <>
                  {(files.length > 0 || (!item.type && item.notes.trim())) &&
                    item.scope === 'current' &&
                    ['Disponível', 'Necessita conferência'].includes(status) && (
                      <button
                        className={link}
                        disabled={busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Confirma que conferiu o conteúdo, os requisitos e os arquivos desta exigência?',
                            )
                          )
                            modify.mutate({ action: 'review', id: item.id, versions: r.versions });
                        }}
                      >
                        Conferir
                      </button>
                    )}
                  {item.type === 'PROPOSTA_COMERCIAL' ? (
                    <button className={link} onClick={() => openProposal(item.id)}>
                      Preparar proposta
                    </button>
                  ) : canWrite && (
                    <Link className={link} state={returnState} to={createLink(r)}>
                      {r.draft ? 'Continuar edição' : 'Criar documento'}
                    </Link>
                  )}
                  <button className={link} onClick={() => upload(r)}>
                    {status === 'Vencido' || status === 'Fora do prazo de emissão' ? 'Substituir' : 'Anexar'}
                  </button>
                  <button
                    className={link}
                    onClick={() => {
                      focus(item.id);
                      show('files');
                    }}
                  >
                    Selecionar
                  </button>
                </>
              )}
            </>
          )}
          <button
            className={link}
            onClick={() => {
              focus(item.id);
              show('edit');
            }}
          >
            {needsReview ? 'Avaliar' : 'Editar'}
          </button>
        </div>
      </div>
    );
  };
  return (
    <section className="grid min-w-0 gap-4 text-sm text-slate-800 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link className={link + ' flex items-center gap-1'} state={returnState}
          to={origin ? '/documentos?aba=' + origin + '&edital=' + id : '/acompanhamento'}>
          <ArrowLeft size={15} /> {origin ? 'Documentos' : 'Meus editais'}
        </Link>
        <Button size="sm" variant="secondary" icon={<FileText size={16} />} onClick={() => show('official')}>
          Arquivos oficiais
        </Button>
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">
            {n.modalityName} {n.purchaseNumber ?? id}
          </h1>
          <b className="text-teal-700 dark:text-teal-300">{progressLabel}</b>
        </div>
        <p>
          {[n.agencyName, n.cityName, n.state, n.processNumber && 'Processo ' + n.processNumber]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className="line-clamp-2 text-slate-500 dark:text-slate-300" title={n.procurementObject}>
          {n.procurementObject}
        </p>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span>Abertura {formatIsoDateTime(n.proposalOpensAt)}</span>
          <span>Prazo {formatIsoDateTime(n.proposalClosesAt)}</span>
          <CountdownBadge closesAt={n.proposalClosesAt} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <strong>
          {counts.done} de {counts.total} conferidos
        </strong>
        <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          <div className="h-full rounded-full bg-teal-600" style={{ width: counts.percent + '%' }} />
        </div>
        <strong>{counts.percent}%</strong>
        <span>
          {counts.pending.length} {counts.pending.length === 1 ? 'pendência' : 'pendências'}
        </span>
      </div>
      {(data.outdated || (analysis.data?.outdated && !state.validated)) && (
        <p role="alert">O edital foi alterado desde a última análise. Confira as alterações.</p>
      )}
      {(error || downloadError || analysis.error || start.error || analysis.data?.error) && (
        <p role="alert" className="text-red-600 dark:text-red-300">
          {error || downloadError || analysis.error?.message || start.error?.message || analysis.data?.error}
        </p>
      )}
      {area === 'proposta' ? (
        <ProposalDraftsTab
          documents={availableFiles}
          storageAvailable={data.storageAvailable}
          accountId={account}
          noticeId={id}
          canConfigureAi={canConfigure}
          requirementId={selectedProposal}
          anonymous={proposalItem?.anonymous}
          officialModel={proposalItem?.officialModel}
          officialFile={state.sources.find((s) => s.id === proposalItem?.source?.evidence.source)?.downloadId}
          onContinue={back}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold">Checklist</h2>
            {provider ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<Sparkles size={15} />}
                disabled={busy || running}
                onClick={() => start.mutate()}
              >
                {running
                  ? stages[analysis.data?.stage ?? 'fetch']
                  : state.analysis
                    ? 'Atualizar análise'
                    : 'Analisar edital'}
              </Button>
            ) : (
              canConfigure && (
                <Link className={link} to="/configuracoes/integracoes-ia">
                  Integrações de IA
                </Link>
              )
            )}
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus size={16} />}
              onClick={() => {
                focus(undefined);
                show('edit');
              }}
            >
              Incluir exigência
            </Button>
            <Button size="sm" onClick={() => openProposal()}>
              {price?.ids.length ? 'Ver proposta' : 'Preparar proposta'}
            </Button>
          </div>
          {state.analysis && state.complete && !running && !data.outdated && (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Análise concluída. Confira os trechos e confirme os documentos aplicáveis.
            </p>
          )}
          {state.analysis && !state.complete && !state.validated && (
            <p role="alert">Leitura parcial. Confira as fontes e complete as exigências manualmente.</p>
          )}
          {!!state.sources.length && (
            <details>
              <summary className="cursor-pointer">Fontes da análise ({state.sources.length})</summary>
              {state.sources.map((s) => (
                <button key={s.id} className={link + ' block py-1 text-left'} onClick={() => openSource(s)}>
                  {s.name} · {sources[s.status]}
                </button>
              ))}
            </details>
          )}
          <div className={panel + ' overflow-hidden'}>
            <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_9rem_minmax(14rem,1fr)] gap-2 px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-300 lg:grid">
              <span>Exigência</span>
              <span>Referência</span>
              <span>Situação</span>
              <span>Ações</span>
            </div>
            {!rows.length && (
              <p className="p-6 text-center">
                {provider
                  ? 'Analise o edital ou inclua uma exigência para iniciar.'
                  : 'Inclua as exigências manualmente para iniciar.'}
              </p>
            )}
            {categories.map((category) => {
              const group = rows.filter(
                ({ item }) =>
                  (item.removed
                    ? 'Removidas na reanálise'
                    : item.scope === 'future'
                      ? 'Obrigações futuras'
                      : item.category) === category,
              );
              const hidden = collapsed.includes(category);
              return (
                <div key={category}>
                  <button
                    className="flex min-h-[var(--action-compact)] w-full items-center gap-2 rounded-lg bg-slate-100 px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide dark:bg-slate-700"
                    aria-expanded={!hidden}
                    onClick={() => fold(hidden ? collapsed.filter((c) => c !== category) : [...collapsed, category])}
                  >
                    <ChevronDown size={14} className={hidden ? '-rotate-90' : ''} />
                    {category}
                    <span className="ml-auto">
                      {group.filter((r) => r.status === 'Conferido').length}/
                      {group.filter((r) => !r.item.removed && ['current', 'evaluate'].includes(r.item.scope)).length}
                    </span>
                  </button>
                  {!hidden && group.map(actions)}
                </div>
              );
            })}
          </div>
          <Sanctions />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              icon={<Download size={16} />}
              disabled={!rows.some((r) => r.ids.length)}
              onClick={() => show('package')}
            >
              Baixar pacote
            </Button>
            <Button
              disabled={busy || running || ready}
              onClick={() => {
                setConfirm(false);
                show('review');
              }}
            >
              Marcar como pronta
            </Button>
          </div>
        </>
      )}
      {dialog === 'official' && (
        <Dialog portal open title="Arquivos oficiais" size="xl" onClose={() => show(undefined)}>
          <NoticeFilesTab noticeId={id} sourceLink={n.sourceSystemLink} />
        </Dialog>
      )}
      {dialog === 'edit' && (
        <RequirementDialog
          item={row?.item}
          busy={busy}
          error={error}
          close={() => show(undefined)}
          save={(fields) => modify.mutate({ action: row ? 'edit' : 'add', id: row?.item.id, fields })}
        />
      )}
      {(dialog === 'files' || dialog === 'package') && (
        <PreparationFiles
          row={dialog === 'files' ? row : undefined}
          data={data}
          busy={busy}
          error={error}
          close={() => show(undefined)}
          save={(files, category) => modify.mutate(
            dialog === 'files' ? { action: 'link', id: row?.item.id, files } : { action: 'package', files, category },
          )}
        />
      )}
      {dialog === 'review' && (
        <Dialog open portal centered title="Conferência final" onClose={() => show(undefined)}>
          <div className="grid gap-3 text-sm">
            {!counts.total && <p>Inclua as exigências da fase atual.</p>}
            {counts.pending.map((label, i) => (
              <p key={i}>{label}</p>
            ))}
            {data.needsValidation && (
              <Button
                variant="secondary"
                disabled={busy || running || data.pending}
                onClick={() => {
                  if (
                    window.confirm(
                      'Conferiu todos os arquivos oficiais, inclusive os não processados, e completou a lista manualmente?',
                    )
                  )
                    modify.mutate({ action: 'validate' });
                }}
              >
                Confirmar revisão manual das fontes
              </Button>
            )}
            {counts.canFinish && (
              <label>
                <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Conferi a
                documentação para a fase atual. Esta confirmação é interna.
              </label>
            )}
            <Button
              disabled={!confirm || busy || running || !counts.canFinish}
              onClick={() => modify.mutate({ action: 'finish' })}
            >
              Confirmar preparação
            </Button>
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog>
      )}
      {form && formError && (
        <Dialog portal open centered title="Anexar documento" onClose={() => setForm(null)}>
          <LoadError
            message={formError.message}
            retrying={formData.isFetching || people.isFetching || lists.isFetching}
            onRetry={() => {
              if (formData.error) void formData.refetch();
              if (people.error) void people.refetch();
              if (lists.error) void lists.refetch();
            }}
          />
        </Dialog>
      )}
      {form && !formError && (
        !formData.data || !people.data || !lists.data ? (
          <Dialog portal open centered title="Anexar documento" onClose={() => setForm(null)}>
            <LoadingBlock label="Carregando dados do formulário…" />
          </Dialog>
        ) : (
          <DocumentFormDialog
            target={form}
            types={lists.data.documentTypes}
            people={people.data.items}
            storageAvailable={data.storageAvailable}
            companyCnpj={formData.data.companyCnpj}
            accountingYears={formData.data.accountingYears}
            onClose={() => setForm(null)}
            onSaved={(file) => {
              if (row)
                modify.mutate({
                  action: 'link',
                  id: row.item.id,
                  files: [...row.ids.filter((i) => form.mode !== 'edit' || i !== form.document.id), file.id],
                });
            }}
          />
        )
      )}
      {preview && <AttachmentPreviewDialog path={preview.path} title={preview.title} onClose={() => view(undefined)} />}
    </section>
  );
}
