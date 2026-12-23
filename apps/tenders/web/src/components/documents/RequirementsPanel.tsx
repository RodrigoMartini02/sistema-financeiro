import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, FileText, Plus, Sparkles } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { InfoBanner } from '@ui/components/InfoBanner';
import { DOCUMENT_PAGE_NAMES, findDocumentType, isDeclaration, isPersonalDocument, type DocumentGroup } from '../../../../api/src/domains';
import type { PreparationCommand, PreparationView } from '../../../../api/src/services/preparations';
import type { ProposalSource } from '../../../../api/src/services/proposalAnalysisTypes';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useVaultPeople } from '../../hooks/useVault';
import { tendersRequest, tendersSummaryRequest } from '../../services/tendersApi';
import { tenderForegroundRetry, type TendersApiError } from '../../services/tendersApiError';
import { tendersQueryKeys } from '../../services/queryKeys';
import {
  fetchProposalAiSettings,
  fetchProposalAnalysis,
  proposalAiSettingsKey,
  startProposalAnalysis,
} from '../../services/proposalDraftService';
import { vaultDocumentFilePath } from '../../services/vaultService';
import { typeCreationLink } from '../../utils/documentTabs';
import { AttachmentPreviewDialog } from '../AttachmentPreviewDialog';
import { DocumentFormDialog, type DocumentFormTarget } from '../DocumentFormDialog';
import { LoadError, LoadingBlock } from '../LoadStates';
import { NoticeFilesTab } from '../NoticeFilesTab';
import { PreparationFiles } from '../PreparationFiles';
import { RequirementDialog } from '../RequirementDialog';

type Row = PreparationView['rows'][number];
type DocumentFormData = { companyCnpj: string | null; accountingYears: number[] };
const link = 'tenders-text-action font-medium text-teal-700 hover:underline dark:text-teal-300';
const sources = { text: 'Lido', visual: 'Leitura visual', partial: 'Leitura parcial', unavailable: 'Indisponível' };
const stages = {
  fetch: 'Obtendo arquivos oficiais…',
  read: 'Lendo edital e anexos…',
  extract: 'Identificando exigências…',
  compare: 'Comparando documentos…',
};

/**
 * Exigências do edital escolhido em Documentos: a análise lê o edital, cada exigência se vincula a um tipo da conta e aos
 * arquivos do acervo, e o que a conta ainda não tem aparece como "Tipo a criar". Só vincula e anexa o que já existe.
 */
export function RequirementsPanel({ account, noticeId, group, canConfigure, onOpenProposal }: {
  account: number;
  noticeId: number;
  group: DocumentGroup;
  canConfigure: boolean;
  onOpenProposal: () => void;
}) {
  const [params] = useSearchParams();
  const client = useQueryClient();
  const [dialog, show] = useState<'edit' | 'files' | 'review' | 'official'>();
  const [active, focus] = useState<string>();
  const [preview, view] = useState<{ path: string; title: string }>();
  const [form, setForm] = useState<DocumentFormTarget | null>(null);
  const [collapsed, fold] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const people = useVaultPeople(!!form);
  const formData = useQuery<DocumentFormData, TendersApiError>({
    queryKey: [...tendersQueryKeys.vault, 'document-form', account],
    enabled: !!form,
    ...tenderForegroundRetry,
    queryFn: ({ signal }) => tendersSummaryRequest<DocumentFormData>('/vault/document-form', signal),
  });
  const lists = useDomainLists();
  const catalog = lists.data?.documentTypes;
  const path = '/preparations/' + noticeId;
  const key = ['preparations', account, noticeId];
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
  const aiKey = ['tenders', 'proposal-analysis', account, noticeId, provider];
  const analysis = useQuery({
    queryKey: aiKey,
    enabled: !!provider,
    queryFn: ({ signal }) => fetchProposalAnalysis(noticeId, provider!, signal),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 2500 : false),
  });
  const start = useMutation({
    mutationFn: () => startProposalAnalysis(noticeId, provider!),
    onSuccess: (data) => client.setQueryData(aiKey, data),
  });
  const data = query.data;
  const row = data?.rows.find((r) => r.item.id === active);
  const modify = useMutation({
    mutationFn: (command: Omit<PreparationCommand, 'revision'>) =>
      tendersRequest<PreparationView>(path, {
        method: 'POST',
        body: JSON.stringify({ ...command, revision: data!.revision }),
      }),
    onSuccess: (next, command) => {
      client.setQueryData(key, next);
      show(undefined);
      if (command.action === 'sign') void client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
    },
    onError: () => void query.refetch(),
  });
  const timestamp = analysis.data?.updatedAt;
  const status = analysis.data?.status;
  useEffect(() => {
    if (status === 'ready' || status === 'running' || status === 'error') {
      void client.invalidateQueries({ queryKey: key });
    }
  }, [status, timestamp, account, noticeId, client]);
  useEffect(() => {
    if (data?.pending && !modify.isPending && !modify.isError) modify.mutate({ action: 'sync' });
  }, [data?.pending, modify.isPending, modify.isError]);
  const position = params.get('foco');
  useEffect(() => {
    if (!data || !position) return;
    const requirement = document.getElementById('requirement-' + position);
    requirement?.scrollIntoView({ block: 'center' });
    requirement?.focus({ preventScroll: true });
  }, [position, !!data]);

  if (query.error) return <LoadError message={query.error.message} onRetry={() => void query.refetch()} />;
  if (!data) return <LoadingBlock label="Conferindo exigências do edital…" />;
  const { state, counts, rows, files: availableFiles } = data;
  const formError = formData.error ?? people.error ?? lists.error;
  const busy = modify.isPending;
  const running = start.isPending || status === 'running';
  const ready = state.ready && counts.canFinish && (!analysis.data?.outdated || state.validated);
  const progressLabel = running ? 'Em análise' : ready ? 'Pronta'
    : data.outdated || state.ready ? 'Revisão necessária'
      : counts.canFinish ? 'Aguardando conferência' : data.revision ? 'Em preparação' : 'Não iniciada';
  const categoryOf = ({ item }: Row) => item.removed ? 'Removidas na reanálise' : item.scope === 'future' ? 'Obrigações futuras' : item.category;
  const categories = [...new Set(rows.map(categoryOf))];
  // Abre só o grupo da aba atual; os outros ficam recolhidos até a pessoa abrir.
  const folded = collapsed ?? categories.filter((category) => category !== DOCUMENT_PAGE_NAMES[group]);
  const error = modify.error?.message;
  const typeOf = (id: string | null) => findDocumentType(catalog, id);

  function openSource(source: ProposalSource) {
    if (source.downloadId)
      view({ path: '/notices/' + noticeId + '/files/' + source.downloadId + '/download', title: source.name });
    else show('official');
  }
  function upload(r: Row) {
    focus(r.item.id);
    const type = typeOf(r.item.type);
    const previous = availableFiles.find((f) => r.ids.includes(f.id) && !f.supersededAt);
    if (previous && (r.status === 'Vencido' || r.status === 'Fora do prazo de emissão'))
      setForm({ mode: 'edit', document: previous });
    else
      setForm({
        mode: 'create',
        originNoticeId: type && (type.page === 'declaracoes' || type.page === 'proposta') ? noticeId : undefined,
        type: r.item.type ?? undefined,
        personId: r.item.personId ?? undefined,
        owner: isPersonalDocument(type) ? 'PESSOA' : 'EMPRESA',
        declaration: isDeclaration(type),
        accountingYear: r.item.year ?? undefined,
      });
  }
  function createLink(r: Row) {
    const item = r.item;
    const type = typeOf(item.type);
    const search = new URLSearchParams({
      aba: type?.page === 'declaracoes' ? 'declaracoes' : group, edital: String(noticeId), exigencia: item.id, nome: item.label,
    });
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
    const { item, status, missingType } = r;
    const reference = item.source?.evidence;
    const origin = state.sources.find((s) => s.id === reference?.source);
    const files = availableFiles.filter((f) => r.ids.includes(f.id));
    const needsReview = item.scope === 'evaluate' || !!item.change;
    const enabled = !item.removed && item.scope === 'current';
    const type = typeOf(item.type);
    const canWrite = r.draft || !type || type.page === 'declaracoes';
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
            {[type?.name, item.change, item.manual ? 'Manual' : item.edited ? 'Ajustada' : '', item.phase,
              item.lot && 'Lote ' + item.lot, item.due, item.condition, item.notes].filter(Boolean).join(' · ')}
          </p>
          {files.map((f) => (
            <button key={f.id} className={link + ' block max-w-full truncate text-xs'}
              onClick={() => view({ path: vaultDocumentFilePath(f.id), title: f.fileName })}>
              {f.fileName}
            </button>
          ))}
          {missingType && !files.length && (
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
              Tipo sugerido: {missingType.name} · {DOCUMENT_PAGE_NAMES[missingType.page]}
            </p>
          )}
          {item.officialModel && (
            <p className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">Modelo obrigatório · {item.officialModel}</p>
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
          <span className={'inline-block rounded-md px-2 py-1 text-xs font-medium ' + (
            status === 'Conferido' ? 'bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100'
              : status === 'Vencido' || status === 'Proposta desatualizada' ? 'bg-red-100 text-red-900'
                : status === 'Tipo a criar' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200')}>
            {status}
          </span>
        </div>
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 text-xs">
          {enabled && status === 'Tipo a criar' && missingType && (
            <Link className={link} to={typeCreationLink(noticeId, missingType.name, missingType.page)}>Criar tipo</Link>
          )}
          {enabled && status !== 'Tipo a criar' && (
            <>
              {r.ids.length > 0 && (
                <button className={link} onClick={() => { focus(item.id); show('files'); }}>Visualizar</button>
              )}
              {status === 'Assinatura pendente' && (
                <button className={link} disabled={busy} onClick={() => {
                  if (window.confirm('Confirma que verificou a assinatura dos arquivos selecionados?'))
                    modify.mutate({ action: 'sign', id: item.id, versions: r.versions });
                }}>Conferir assinatura</button>
              )}
              {status === 'Conferido' ? (
                <button className={link} disabled={busy} onClick={() => modify.mutate({ action: 'reopen', id: item.id })}>Reabrir</button>
              ) : (
                <>
                  {(files.length > 0 || (!item.type && item.notes.trim())) && ['Disponível', 'Necessita conferência'].includes(status) && (
                    <button className={link} disabled={busy} onClick={() => {
                      if (window.confirm('Confirma que conferiu o conteúdo, os requisitos e os arquivos desta exigência?'))
                        modify.mutate({ action: 'review', id: item.id, versions: r.versions });
                    }}>Conferir</button>
                  )}
                  {type?.page === 'proposta' ? (
                    <button className={link} onClick={onOpenProposal}>Preparar proposta</button>
                  ) : canWrite && (
                    <Link className={link} to={createLink(r)}>{r.draft ? 'Continuar edição' : 'Criar documento'}</Link>
                  )}
                  {item.type && <button className={link} onClick={() => upload(r)}>
                    {status === 'Vencido' || status === 'Fora do prazo de emissão' ? 'Substituir' : 'Anexar'}
                  </button>}
                  {item.type && <button className={link} onClick={() => { focus(item.id); show('files'); }}>Selecionar</button>}
                </>
              )}
            </>
          )}
          <button className={link} onClick={() => { focus(item.id); show('edit'); }}>
            {needsReview || status === 'Tipo a criar' ? 'Vincular tipo' : 'Editar'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <section aria-label="Exigências do edital" className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold">Exigências do edital · <span className="text-teal-700 dark:text-teal-300">{progressLabel}</span></h2>
        <Button size="sm" variant="secondary" icon={<FileText size={15} />} onClick={() => show('official')}>Arquivos oficiais</Button>
        {provider ? (
          <Button size="sm" variant="secondary" icon={<Sparkles size={15} />} disabled={busy || running} onClick={() => start.mutate()}>
            {running ? stages[analysis.data?.stage ?? 'fetch'] : state.analysis ? 'Atualizar análise' : 'Analisar edital'}
          </Button>
        ) : canConfigure && <Link className={link} to="/configuracoes/integracoes-ia">Integrações de IA</Link>}
        <Button size="sm" variant="secondary" icon={<Plus size={16} />} onClick={() => { focus(undefined); show('edit'); }}>
          Incluir exigência
        </Button>
        <Button size="sm" disabled={busy || running || ready || !rows.length} onClick={() => { setConfirm(false); show('review'); }}>
          Marcar como pronta
        </Button>
      </div>
      {rows.length > 0 && <div className="flex flex-wrap items-center gap-3">
        <strong>{counts.done} de {counts.total} conferidos</strong>
        <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          <div className="h-full rounded-full bg-teal-600" style={{ width: counts.percent + '%' }} />
        </div>
        <span>{counts.pending.length} {counts.pending.length === 1 ? 'pendência' : 'pendências'}</span>
      </div>}
      {(data.outdated || (analysis.data?.outdated && !state.validated)) && (
        <p role="alert">O edital foi alterado desde a última análise. Confira as alterações.</p>
      )}
      {(error || analysis.error || start.error || analysis.data?.error) && (
        <p role="alert" className="text-red-600 dark:text-red-300">
          {error || analysis.error?.message || start.error?.message || analysis.data?.error}
        </p>
      )}
      {state.analysis && !state.complete && !state.validated && (
        <p role="alert">Leitura parcial. Confira as fontes e complete as exigências manualmente.</p>
      )}
      {data.toCreate.length > 0 && (
        <InfoBanner variant="warn">
          <span className="block font-semibold">
            {data.toCreate.length === 1 ? 'Falta criar 1 tipo de documento' : 'Faltam criar ' + data.toCreate.length + ' tipos de documento'}
          </span>
          <span className="block">Crie em Configurações → Tipos de documento e depois vincule à exigência.</span>
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {data.toCreate.map((suggestion) => (
              <Link key={suggestion.name} className={link} to={typeCreationLink(noticeId, suggestion.name, suggestion.page)}>
                {suggestion.name} · {DOCUMENT_PAGE_NAMES[suggestion.page]}
              </Link>
            ))}
          </span>
        </InfoBanner>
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
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
        <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_9rem_minmax(14rem,1fr)] gap-2 px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-300 lg:grid">
          <span>Exigência</span>
          <span>Referência</span>
          <span>Situação</span>
          <span>Ações</span>
        </div>
        {!rows.length && (
          <p className="p-6 text-center">
            {provider ? 'Analise o edital ou inclua uma exigência para apontar o que falta.' : 'Inclua as exigências manualmente para começar.'}
          </p>
        )}
        {categories.map((category) => {
          const items = rows.filter((r) => categoryOf(r) === category);
          const hidden = folded.includes(category);
          return (
            <div key={category}>
              <button
                className="flex min-h-[var(--action-compact)] w-full items-center gap-2 bg-slate-100 px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide dark:bg-slate-700"
                aria-expanded={!hidden}
                onClick={() => fold(hidden ? folded.filter((c) => c !== category) : [...folded, category])}
              >
                <ChevronDown size={14} className={hidden ? '-rotate-90' : ''} />
                {category}
                <span className="ml-auto">
                  {items.filter((r) => r.status === 'Conferido').length}/
                  {items.filter((r) => !r.item.removed && ['current', 'evaluate'].includes(r.item.scope)).length}
                </span>
              </button>
              {!hidden && items.map(actions)}
            </div>
          );
        })}
      </div>
      {dialog === 'official' && (
        <Dialog portal open title="Arquivos oficiais" size="xl" onClose={() => show(undefined)}>
          <NoticeFilesTab noticeId={noticeId} />
        </Dialog>
      )}
      {dialog === 'edit' && (
        <RequirementDialog
          item={row?.item}
          missingType={row?.missingType ?? undefined}
          noticeId={noticeId}
          types={catalog}
          busy={busy}
          error={error}
          close={() => show(undefined)}
          save={(fields) => modify.mutate({ action: row ? 'edit' : 'add', id: row?.item.id, fields })}
        />
      )}
      {dialog === 'files' && row && (
        <PreparationFiles row={row} data={data} busy={busy} error={error} close={() => show(undefined)}
          save={(files) => modify.mutate({ action: 'link', id: row.item.id, files })} />
      )}
      {dialog === 'review' && (
        <Dialog open portal centered title="Conferência final" onClose={() => show(undefined)}>
          <div className="grid gap-3 text-sm">
            {!counts.total && <p>Inclua as exigências da fase atual.</p>}
            {counts.pending.map((label, i) => <p key={i}>{label}</p>)}
            {data.needsValidation && (
              <Button variant="secondary" disabled={busy || running || data.pending} onClick={() => {
                if (window.confirm('Conferiu todos os arquivos oficiais, inclusive os não processados, e completou a lista manualmente?'))
                  modify.mutate({ action: 'validate' });
              }}>Confirmar revisão manual das fontes</Button>
            )}
            {counts.canFinish && (
              <label>
                <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Conferi a
                documentação para a fase atual. Esta confirmação é interna.
              </label>
            )}
            <Button disabled={!confirm || busy || running || !counts.canFinish} onClick={() => modify.mutate({ action: 'finish' })}>
              Confirmar preparação
            </Button>
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog>
      )}
      {form && formError && (
        <Dialog portal open centered title="Anexar documento" onClose={() => setForm(null)}>
          <LoadError message={formError.message} retrying={formData.isFetching || people.isFetching || lists.isFetching}
            onRetry={() => {
              if (formData.error) void formData.refetch();
              if (people.error) void people.refetch();
              if (lists.error) void lists.refetch();
            }} />
        </Dialog>
      )}
      {form && !formError && (
        !formData.data || !people.data || !catalog ? (
          <Dialog portal open centered title="Anexar documento" onClose={() => setForm(null)}>
            <LoadingBlock label="Carregando dados do formulário…" />
          </Dialog>
        ) : (
          <DocumentFormDialog
            target={form}
            types={catalog}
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
