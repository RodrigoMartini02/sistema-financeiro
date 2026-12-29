import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, FolderOpen, LoaderCircle, Plus, Sparkles } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { useConfirm } from '@ui/context/ConfirmContext';
import { findDocumentType, isDeclaration, isPersonalDocument } from '../../../../api/src/domains';
import type { PreparationView } from '../../../../api/src/services/preparations';
import type { ProposalAnalysis, ProposalEvidence, ProposalSource } from '../../../../api/src/services/proposalAnalysisTypes';
import { useDocumentTypes } from '../../hooks/useDocumentTypes';
import { useNoticeAnalysis } from '../../hooks/useNoticeAnalysis';
import { useChangePreparation, usePendingChanges, usePreparation } from '../../hooks/usePreparation';
import { useVaultPeople } from '../../hooks/useVault';
import { vaultDocumentFilePath } from '../../services/vaultService';
import type { DocumentTypeInfo, VaultDocument } from '../../types';
import { formatIsoDateTime } from '../../utils/dates';
import { AttachmentPreviewDialog } from '../AttachmentPreviewDialog';
import type { DocumentFormTarget } from '../DocumentFormDialog';
import { LoadError, LoadingBlock } from '../LoadStates';
import { NoticeFilesTab } from '../NoticeFilesTab';
import { PreparationFiles } from '../PreparationFiles';
import { RequirementDialog } from '../RequirementDialog';
import { AddTypeDialog } from './AddTypeDialog';
import { AttachDocument } from './AttachDocument';
import type { ToolbarGroup } from './DocumentsToolbar';
import { DownloadDialog } from './DownloadDialog';
import { NoticeHighlights } from './NoticeHighlights';
import { EvidenceButton, RequirementsTable, RequirementText, SIGNALS, type RequirementHandlers } from './RequirementsTable';
import {
  filesOf, filesToLink, writeDeclarationLink, type RequirementCommand, type RequirementRow,
} from './requirementRows';

const STAGES: Readonly<Record<NonNullable<ProposalAnalysis['stage']>, string>> = {
  fetch: 'Baixando os arquivos do edital…',
  read: 'Lendo o edital e os anexos…',
  extract: 'Separando o que o edital exige…',
  compare: 'Comparando com os seus documentos…',
};

/** Os grupos que não entram na lista nem na contagem. */
const SIDE_GROUPS: readonly { id: RequirementRow['group']; title: string }[] = [
  { id: 'company', title: 'Não valem para a sua empresa' },
  { id: 'later', title: 'Depois de vencer' },
  { id: 'excluded', title: 'Não se aplica' },
];

type OpenDialog = { kind: 'official' | 'download' }
  | { kind: 'requirement'; id?: string }
  | { kind: 'files' | 'type'; id: string }
  | { kind: 'attach'; id: string; target: DocumentFormTarget };

function Counts({ counts }: { counts: PreparationView['counts'][ToolbarGroup] }) {
  const signals = [
    { signal: 'ok', count: counts.ok, text: 'em ordem' },
    { signal: 'check', count: counts.check, text: 'para conferir' },
    { signal: 'missing', count: counts.missing, text: 'faltando' },
  ] as const;
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 font-medium">
      {signals.map(({ signal, count, text }) => {
        const { icon: Icon, tone } = SIGNALS[signal];
        return <span key={signal} className="inline-flex items-center gap-1.5">
          <Icon size={18} className={tone} aria-hidden="true" />{count} {text}
        </span>;
      })}
      <span className="font-normal text-slate-600 dark:text-slate-300">{counts.reviewed} de {counts.total} conferidos por você</span>
    </p>
  );
}

function Warning({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
      <p className="min-w-0 flex-1 basis-64 [overflow-wrap:anywhere]">{children}</p>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

function SideGroup({ title, rows, sources, disabled, onOpen, onRestore }: {
  title: string;
  rows: readonly RequirementRow[];
  sources: readonly ProposalSource[];
  disabled: boolean;
  onOpen: (evidence: ProposalEvidence) => void;
  onRestore: (row: RequirementRow) => void;
}) {
  if (!rows.length) return null;
  return (
    <details>
      <summary className="tenders-disclosure font-medium">{title} ({rows.length})</summary>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800">
        {rows.map((row) => {
          const { item } = row;
          return <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5">
            <div className="grid min-w-0 flex-1 basis-64 gap-0.5">
              <p className="font-medium">
                {[item.reference, item.label].filter(Boolean).join(' · ')}{' '}
                {item.source && <EvidenceButton evidence={item.source.evidence} sources={sources} onOpen={onOpen} />}
              </p>
              {item.removed && <p className="text-xs">Saiu do edital na última leitura</p>}
              <RequirementText row={row} />
            </div>
            <Button type="button" size="sm" variant="secondary" disabled={disabled} aria-label={'Trazer para a lista: ' + item.label}
              onClick={() => onRestore(row)}>Trazer para a lista</Button>
          </li>;
        })}
      </ul>
    </details>
  );
}

/**
 * O de/para do edital escolhido em Documentos: o que ele exige, o que a empresa tem e o que falta. A IA só lê o edital; a
 * comparação é regra do sistema e quem confere é a pessoa.
 */
export function RequirementsPanel({ account, noticeId, group, canConfigure, onOpenProposal }: {
  account: number;
  noticeId: number;
  group: ToolbarGroup;
  canConfigure: boolean;
  onOpenProposal: () => void;
}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const types = useDocumentTypes();
  const people = useVaultPeople(true).data?.items ?? [];
  const list = usePreparation(account, noticeId);
  const analysis = useNoticeAnalysis(account, noticeId);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [preview, setPreview] = useState<{ path: string; title: string; page?: number } | null>(null);
  const [problem, setProblem] = useState('');
  const change = useChangePreparation(account, noticeId, ({ message }) => setProblem(message));
  const sync = useChangePreparation(account, noticeId);
  const pending = usePendingChanges(account, noticeId);
  const { data } = list;

  // A leitura nova entra na lista assim que termina.
  useEffect(() => {
    if (data?.pending && !sync.isPending && !sync.isError) sync.mutate({ action: 'sync' });
  }, [data?.pending, sync.isPending, sync.isError]);

  const highlighted = params.get('foco');
  const loaded = !!data;
  useEffect(() => {
    if (!loaded || !highlighted) return;
    const row = document.getElementById('requirement-' + highlighted);
    row?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  }, [highlighted, loaded]);

  if (!data) return list.error
    ? <LoadError message={list.error.message} retrying={list.isFetching} onRetry={() => void list.refetch()} />
    : <LoadingBlock label="Conferindo as exigências do edital…" />;

  const { rows, files, sources } = data;
  const listed = rows.filter((row) => row.page === group && row.group === 'main');
  const reminders = rows.filter(({ item }) => data.reminders.includes(item.id));
  const unread = sources.filter(({ status }) => status === 'partial' || status === 'unavailable').map(({ name }) => name).join(', ');
  const started = data.analysed || rows.length > 0;
  const close = () => setDialog(null);
  const current = dialog && 'id' in dialog ? rows.find(({ item }) => item.id === dialog.id) : undefined;

  function send(command: RequirementCommand, done?: (next: PreparationView) => void) {
    setProblem('');
    change.mutate(command, { onSuccess: done });
  }
  function open(next: OpenDialog) {
    setProblem('');
    setDialog(next);
  }
  function openEvidence({ source: id, page }: ProposalEvidence) {
    const source = sources.find((entry) => entry.id === id);
    if (!source?.downloadId) {
      open({ kind: 'official' });
      return;
    }
    setPreview({
      path: `/notices/${noticeId}/files/${source.downloadId}/download`,
      title: source.archive ? source.name + ' · dentro de ' + source.archive : source.name,
      page: source.unpaged || source.archive ? undefined : page,
    });
  }
  function attachTo({ item }: RequirementRow, type: DocumentTypeInfo | undefined) {
    open({ kind: 'attach', id: item.id, target: {
      mode: 'create', type: type?.id, owner: isPersonalDocument(type) ? 'PESSOA' : 'EMPRESA', declaration: isDeclaration(type),
      originNoticeId: isDeclaration(type) ? noticeId : undefined,
    } });
  }
  /** O tipo passou a existir na lista da empresa: liga a exigência a ele e segue para o que falta. */
  function adoptType({ item }: RequirementRow, type: DocumentTypeInfo) {
    send({ action: 'edit', id: item.id, fields: { type: type.id } }, (next) => {
      const row = next.rows.find((entry) => entry.item.id === item.id);
      if (row?.action === 'attach' && type.page === 'habilitacao') {
        attachTo(row, type);
        return;
      }
      // "Novo documento" abre nesta mesma tela: a janela da lista sai antes.
      close();
      if (row?.action === 'create') navigate(writeDeclarationLink(row, noticeId, next.sources));
    });
  }
  function saveAttachment(row: RequirementRow, target: DocumentFormTarget, saved: VaultDocument) {
    // A troca de um arquivo é seguida sozinha: a via nova fica no lugar da antiga.
    const linked = target.mode === 'create' && filesToLink(row, saved.id, findDocumentType(types, saved.type));
    if (linked) send({ action: 'link', id: row.item.id, files: linked });
  }
  async function sign(row: RequirementRow) {
    const names = filesOf(row, files).map(({ fileName }) => fileName).join(', ');
    if (!await confirm({
      title: 'Registrar assinatura?', confirmLabel: 'Está assinado', variant: 'default', portal: true,
      message: `Confirme que ${names} já é a via assinada. Se assinou fora do sistema, use antes "Trocar arquivo" para colocar a via assinada.`,
    })) return;
    send({ action: 'sign', id: row.item.id, versions: row.versions });
  }
  const handlers: RequirementHandlers = {
    openEvidence,
    previewFile: (file) => setPreview({ path: vaultDocumentFilePath(file.id), title: file.fileName }),
    chooseFiles: ({ item }) => open({ kind: 'files', id: item.id }),
    attach: (row, replaced) => replaced ? open({ kind: 'attach', id: row.item.id, target: { mode: 'edit', document: replaced, replacing: true } })
      : attachTo(row, findDocumentType(types, row.item.type)),
    sign: (row) => void sign(row),
    addType: ({ item }) => open({ kind: 'type', id: item.id }),
    edit: ({ item }) => open({ kind: 'requirement', id: item.id }),
    change: (command) => send(command),
  };

  const analyse = analysis.configured && (
    <Button type="button" size="sm" variant={started ? 'secondary' : 'primary'} disabled={analysis.running}
      icon={<Sparkles size={16} aria-hidden="true" />} onClick={analysis.start}>
      {data.analysed ? 'Atualizar análise' : 'Analisar edital'}
    </Button>
  );
  const checkedByHand = <Button type="button" size="sm" variant="secondary" disabled={change.isPending || analysis.running}
    onClick={() => send({ action: 'validate' })}>Já conferi</Button>;
  // Com um diálogo aberto, o erro aparece nele.
  const failure = (dialog ? '' : problem) || sync.error?.message || analysis.error;

  return (
    <section aria-label="Exigências do edital" className="grid min-w-0 gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {started ? data.counts[group].total > 0 && <Counts counts={data.counts[group]} />
          : <p className="min-w-0 flex-1 basis-72">Analise o edital para ver, item por item, o que ele exige e o que a empresa já tem.</p>}
        <div className="flex flex-wrap gap-2">
          {rows.length > 0 && <Button type="button" size="sm" icon={<Download size={16} aria-hidden="true" />}
            onClick={() => open({ kind: 'download' })}>Baixar documentos</Button>}
          {analyse}
          <Button type="button" size="sm" variant="secondary" icon={<FolderOpen size={16} aria-hidden="true" />}
            onClick={() => open({ kind: 'official' })}>Arquivos do edital</Button>
          <Button type="button" size="sm" variant="secondary" icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => open({ kind: 'requirement' })}>Incluir exigência</Button>
        </div>
      </div>
      {analysis.settled && !analysis.configured && <p className="text-slate-600 dark:text-slate-300">
        A leitura do edital por IA ainda não está configurada.{' '}
        {canConfigure ? <Link className="font-medium text-brand-700 underline dark:text-brand-300" to="/configuracoes/integracoes-ia">Abrir Integrações de IA</Link>
          : 'Peça ao titular da conta.'}
      </p>}
      {analysis.running && <p role="status" className="flex items-start gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-brand-800 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200">
        <LoaderCircle size={18} className="mt-px shrink-0 animate-spin" aria-hidden="true" />
        <span>{STAGES[analysis.stage ?? 'fetch']} Costuma levar até 3 minutos. Você pode sair desta tela e voltar.</span>
      </p>}
      {failure && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
        {failure}
        {sync.error && <button type="button" className="ml-2 font-semibold underline" onClick={() => sync.mutate({ action: 'sync' })}>Tentar de novo</button>}
      </p>}
      {!analysis.running && data.outdated && started && <Warning actions={<>{analyse}{checkedByHand}</>}>
        O edital mudou depois da última leitura. Atualize a análise ou confira o que mudou.
      </Warning>}
      {!analysis.running && data.partial && !data.outdated && <Warning actions={checkedByHand}>
        {unread ? 'Não lido: ' + unread + '. Confira e inclua o que faltar.' : 'Parte do edital não pôde ser lida. Confira e inclua o que faltar.'}
      </Warning>}
      {started && <>
        <NoticeHighlights notices={data.notices} reminders={reminders} sources={sources} onOpen={openEvidence}
          onEdit={handlers.edit} onOpenProposal={onOpenProposal} />
        {listed.length > 0 ? <RequirementsTable label="O que o edital exige e o que a empresa tem" rows={listed} files={files} types={types}
          people={people} sources={sources} noticeId={noticeId} pending={pending} highlighted={highlighted} handlers={handlers} />
          : <p className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center dark:border-slate-700 dark:bg-slate-800">
            Nenhuma exigência nesta aba.
          </p>}
        {data.analysed && <p className="text-xs text-slate-600 dark:text-slate-300">
          Análise de apoio. Confira com o edital antes de enviar.
          {analysis.finishedAt && ' Última leitura em ' + formatIsoDateTime(analysis.finishedAt) + '.'}
        </p>}
        {SIDE_GROUPS.map(({ id, title }) => <SideGroup key={id} title={title} sources={sources} disabled={change.isPending}
          rows={rows.filter((row) => row.group === id && (row.page === group || (row.page === 'proposta' && group === 'habilitacao')))}
          onOpen={openEvidence} onRestore={({ item }) => send({ action: 'edit', id: item.id, fields: { scope: 'current' } })} />)}
      </>}

      {dialog?.kind === 'official' && <Dialog portal open title="Arquivos do edital" size="xl" onClose={close}>
        <div className="grid gap-3">
          {unread && <p className="text-sm">Não lido na última análise: {unread}.</p>}
          <NoticeFilesTab noticeId={noticeId} />
        </div>
      </Dialog>}
      {dialog?.kind === 'download' && <DownloadDialog noticeId={noticeId} rows={rows} files={files} types={types} onClose={close} />}
      {dialog?.kind === 'requirement' && (!dialog.id || current) && <RequirementDialog row={current} page={group} types={types}
        busy={change.isPending} error={problem} onClose={close}
        onSave={(fields) => send(current ? { action: 'edit', id: current.item.id, fields } : { action: 'add', fields }, close)} />}
      {dialog?.kind === 'files' && current && <PreparationFiles row={current} files={files} types={types} people={people}
        busy={change.isPending} error={problem} onPreview={handlers.previewFile} onClose={close}
        onSave={(ids) => send({ action: 'link', id: current.item.id, files: ids }, close)} />}
      {dialog?.kind === 'type' && current && <AddTypeDialog row={current} types={types} busy={change.isPending} error={problem}
        onReady={(type) => adoptType(current, type)} onChooseExisting={() => handlers.edit(current)} onClose={close} />}
      {dialog?.kind === 'attach' && current && <AttachDocument account={account} target={dialog.target}
        storageAvailable={data.storageAvailable} onSaved={(saved) => saveAttachment(current, dialog.target, saved)} onClose={close} />}
      {preview && <AttachmentPreviewDialog {...preview} onClose={() => setPreview(null)} />}
    </section>
  );
}
