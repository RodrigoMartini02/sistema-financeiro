import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react';
import { Eye, FileText, Plus } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { ProposalNoticeOption } from '../../../api/src/services/proposalAnalysisTypes';
import { documentsOrigin } from '../utils/documentTabs';
import { Button } from '@ui/components/button';
import { Field, Input, Select } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { MAX_PROPOSAL_ITEMS } from '../../../api/src/services/proposalPricing';
import { createProposalAdaptation, fetchProposalDraft, fetchProposalDrafts, saveProposalDraft, type ProposalDraft,
  type ProposalDocument, type ProposalRequirement } from '../services/proposalDraftService';
import { fetchNotice, fetchProposalNoticeItems } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { TendersApiError } from '../services/tendersApiError';
import type { NoticeItem, VaultDocument } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { LoadError, LoadingBlock } from './LoadStates';
import { ProposalDocumentsPanel } from './ProposalDocumentsPanel';
import { ProposalNoticeItems } from './ProposalNoticeItems';
import { SupplierRegistrationDialog } from './SupplierRegistrationDialog';
import { ProposalAnalysisPanel } from './ProposalAnalysisPanel';
import { useCompanyProfile } from '../hooks/useCompanyProfile';
import { useVaultPeople } from '../hooks/useVault';
import { formatCnpj } from '@ui/utils/brazilDocuments';

import { createPdf } from './documents/print';
import { emptySettings } from './documents/studio';
import { resolveFields } from './documents/variables';
import { AttachmentPreviewDialog } from './AttachmentPreviewDialog';
import { ProposalItemsGrid, useProposalItems, emptyLine, emptyQuoteLine, asEditorLine, localized, TEXT_LIMITS } from './ProposalItemsGrid';

export type ProposalGuard = { canLeave: () => Promise<boolean> };

export function ProposalDraftsTab({
  accountId, noticeId, documents = [], storageAvailable = false, canConfigureAi = false, onContinue, inline = false, guard, choice,
  requirementId, anonymous, officialModel, officialFile,
}: {
  accountId: number;
  noticeId: number;
  inline?: boolean;
  choice?: ProposalNoticeOption;
  guard?: Ref<ProposalGuard>;
  documents?: VaultDocument[];
  storageAvailable?: boolean;
  canConfigureAi?: boolean;
  onContinue?: () => void;
  requirementId?: string;
  anonymous?: boolean;
  officialModel?: string;
  officialFile?: string | null;
}) {
  const idPrefix = useId();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const origin = documentsOrigin(params);
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const key = ['tenders', 'proposal-drafts', accountId] as const;
  const draftList = useQuery({ queryKey: key, queryFn: ({ signal }) => fetchProposalDrafts(signal) });
  const initialDraft = useRef(false);
  const [ready, setReady] = useState(false);
  const [draftId, setDraftId] = useState<string>(() => crypto.randomUUID());
  const [revision, setRevision] = useState(0);
  const [versions, setVersions] = useState<Pick<ProposalDraft, 'originalId' | 'adaptationId'>>({});
  const [title, setTitle] = useState<string | null>(null);
  const [referenceDate, setReferenceDate] = useState('');
  const [representativeId, setRepresentativeId] = useState<number | null>();
  const [savedDeadline, setSavedDeadline] = useState<string | null | undefined>(undefined);
  const [loadedDeadline, setLoadedDeadline] = useState<string | null>(null);
  const [supplierRegistrationOpen, setSupplierRegistrationOpen] = useState(false);
  const [requirements, setRequirements] = useState<ProposalRequirement[]>([]);
  const [selected, setSelected] = useState<ProposalDocument[]>([]);
  const firstLine = () => inline ? emptyQuoteLine('1') : emptyLine('1');
  const editor = useProposalItems(() => [firstLine()]);
  const { lines, setLines, setRemoved, calculations } = editor;
  const [savedDraft, setSavedDraft] = useState<ProposalDraft>();
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const load = useMutation({ mutationFn: (id: string) => fetchProposalDraft(id) });
  const save = useMutation({ mutationFn: saveProposalDraft });
  const adapt = useMutation({ mutationFn: createProposalAdaptation });
  const people = useVaultPeople(true);
  const company = useCompanyProfile();
  const representatives = people.data?.items.filter(({ roles }) => roles.includes('REPRESENTANTE_LEGAL') || roles.includes('PROCURADOR')) ?? [];
  const effectiveRepresentativeId = representativeId === undefined
    ? (representatives.length === 1 ? representatives[0]?.id ?? null : null) : representativeId;
  const representative = representatives.find(({ id }) => id === effectiveRepresentativeId);
  const notice = useQuery({
    queryKey: tendersQueryKeys.notice(noticeId),
    queryFn: () => fetchNotice(noticeId),
    enabled: !inline,
  });
  const number = inline ? choice?.number : notice.data?.purchaseNumber;
  const agency = inline ? choice?.agency : notice.data?.agencyName;
  const noticeName = number
    ? 'Proposta · ' + number + (agency ? ' · ' + agency : '')
    : 'Proposta · Edital ' + noticeId;
  const proposalTitle = title ?? noticeName.slice(0, 120);
  const currentDeadline = inline ? choice?.deadline ?? loadedDeadline : notice.data ? notice.data.proposalClosesAt : loadedDeadline;
  const noticeDeadline = savedDeadline === undefined ? currentDeadline : savedDeadline;
  const visibleDrafts = (draftList.data ?? []).filter((draft) => draft.noticeId === noticeId);
  const cannotStart = revision === 0 && (inline ? choice?.id !== noticeId : notice.data?.tracking?.status !== 'PARTICIPAR');
  const preview = useMutation({
    mutationFn: async (draft: ProposalDraft) => {
      if (!company.data) throw Error('Aguarde o carregamento da empresa.');
      const fields = resolveFields(emptySettings, company.data.company, [], undefined, undefined, draft);
      const rows = fields.grids['proposal.items'];
      if (!rows?.length) throw Error('Preencha a descrição, a quantidade e o preço dos itens e salve o rascunho.');
      const blob = await createPdf({
        kind: 'proposal-preview', rows, total: fields.values['proposal.total'], adapted: !!draft.originalId,
        notice: [number ?? noticeId, agency].filter(Boolean).join(' · '),
      });
      return new File([blob], 'Proposta-' + noticeId + '-rascunho.pdf', { type: 'application/pdf' });
    },
  });
  const busy = preview.isPending || load.isPending || save.isPending || adapt.isPending || (!ready && !draftList.isError);
  const originalId = versions.originalId ?? draftId;
  const adaptationId = versions.originalId ? draftId
    : versions.adaptationId ?? visibleDrafts.find((draft) => draft.id === originalId)?.adaptationId;

  function applyDraft(draft: ProposalDraft) {
    if (inline && draft.noticeId !== noticeId) {
      setFormError('Este rascunho pertence a outro edital.');
      return;
    }
    if (inline && draft.revision && !params.has('novo') && !params.has('editar') && params.get('proposta') !== draft.id) {
      const next = new URLSearchParams(params);
      next.set('proposta', draft.id);
      setParams(next, { replace: true, state: location.state });
    }
    setSavedDraft(draft.revision ? draft : undefined);
    preview.reset();
    setDraftId(draft.id);
    setRevision(draft.revision);
    setVersions({ originalId: draft.originalId, adaptationId: draft.adaptationId });
    setTitle(draft.title || null);
    setReferenceDate(draft.referenceDate ?? '');
    setRepresentativeId(draft.representativeId ?? (draft.revision === 0 ? undefined : null));
    setSavedDeadline(draft.revision ? draft.noticeDeadline ?? null : undefined);
    setLoadedDeadline(draft.currentDeadline ?? null);
    setRequirements(draft.requirements ?? []);
    setSelected(draft.selectedDocuments ?? []);
    setLines(draft.items.length ? draft.items.map(asEditorLine) : [firstLine()]);
    setRemoved(null);
    setDirty(false);
    setMessage('');
    setFormError('');
  }

  useEffect(() => {
    if (initialDraft.current || !draftList.data || draftList.isFetching) return;
    initialDraft.current = true;
    const chosen = params.get('proposta');
    const requested = chosen && visibleDrafts.find((draft) => draft.id === chosen || draft.adaptationId === chosen);
    const latest = requested || visibleDrafts[0];
    if (!latest) {
      setReady(true);
      return;
    }
    load.mutate(chosen && latest.adaptationId === chosen ? chosen : latest.id, {
      onSuccess: applyDraft,
      onSettled: () => setReady(true),
    });
  }, [noticeId, draftList.data, draftList.isFetching, load.mutate]);

  useImperativeHandle(guard, () => ({ canLeave }));
  useEffect(() => {
    if (!inline || !dirty) return;
    const guardUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', guardUnload);
    return () => window.removeEventListener('beforeunload', guardUnload);
  }, [inline, dirty]);

  async function canLeave(): Promise<boolean> {
    if (save.isPending || adapt.isPending) return false;
    return !dirty || await confirm({
      title: 'Descartar alterações?', message: 'O rascunho tem alterações ainda abertas nesta tela.',
      confirmLabel: 'Descartar alterações', variant: 'danger',
    });
  }

  async function openDraft(id: string) {
    if (!id || (id === draftId && !save.isError && !adapt.isError)) return;
    if (!await canLeave()) return;
    save.reset();
    adapt.reset();
    setMessage('');
    setFormError('');
    load.mutate(id, { onSuccess: applyDraft });
  }

  async function newDraft() {
    if (!await canLeave()) return;
    load.reset();
    save.reset();
    adapt.reset();
    applyDraft({ id: crypto.randomUUID(), revision: 0, title: '',
      noticeId, updatedAt: '', items: [] });
  }

  function markChanged() {
    if (preview.isError) preview.reset();
    setDirty(true);
    setMessage('');
    setFormError('');
  }

  function makeAdaptation() {
    adapt.mutate({ id: originalId, revision }, {
      onSuccess(draft) {
        applyDraft(draft);
        void queryClient.invalidateQueries({ queryKey: key });
        setMessage('Proposta readequada aberta.');
      },
    });
  }

  const blank = lines.length === 1 && lines[0]?.number === '1'
    && !lines[0].description && (inline ? !dirty && !revision && lines[0].unit === 'mês' && lines[0].quantity === '12'
      : !lines[0].unit && !lines[0].quantity) && !lines[0].unitPrice && !lines[0].discount && !lines[0].total;
  function importItems(published: NoticeItem[], initial = false) {
    const existing = blank ? [] : lines;
    const numbers = new Set(existing.map(({ number }) => number));
    const additions = published.filter(({ number }) => {
      const key = String(number);
      if (numbers.has(key)) return false;
      numbers.add(key);
      return true;
    })
      .slice(0, MAX_PROPOSAL_ITEMS - existing.length).map((item) => ({
        ...emptyLine(String(item.number)),
        description: (item.description ?? '').slice(0, TEXT_LIMITS.description),
        unit: (item.unit ?? '').slice(0, TEXT_LIMITS.unit),
        quantity: item.quantity && item.quantity > 0 && item.quantity < 1e12 ? localized(item.quantity.toFixed(6)) : '',
      }));
    if (additions.length) {
      setLines([...existing, ...additions]);
      setRemoved(null);
      if (!initial) markChanged();
    }
  }

  const autoImported = useRef<string | null>(null);
  const officialItems = useQuery({
    queryKey: ['tenders', 'proposal-notice-items', noticeId],
    queryFn: ({ signal }) => fetchProposalNoticeItems(noticeId, signal),
    enabled: ready && !cannotStart && (inline || (revision === 0 && !dirty)),
  });
  useEffect(() => {
    if (inline || busy || dirty || !blank || revision !== 0 || cannotStart || !officialItems.data || autoImported.current === draftId) return;
    autoImported.current = draftId;
    if (!officialItems.data.stale) importItems(officialItems.data.records, true);
  }, [busy, dirty, blank, revision, cannotStart, officialItems.data, draftId]);

  function applyAnalysis(suggested: ProposalRequirement[], documents: ProposalDocument[], items: NoticeItem[]) {
    const byType = new Map(requirements.map((item) => [item.type, item]));
    const next = [...requirements];
    const allowed = new Set<string>();
    for (const requirement of suggested) {
      const existing = byType.get(requirement.type);
      if (existing && existing.maxAgeDays !== requirement.maxAgeDays) continue;
      if (!existing && next.length >= 30) continue;
      if (!existing) next.push(requirement);
      allowed.add(requirement.type);
    }
    setRequirements(next);
    setSelected([...selected, ...documents.filter(({ type }) => allowed.has(type))].slice(0, 300));
    if (!referenceDate && currentDeadline && noticeDeadline === currentDeadline) setReferenceDate(currentDeadline.slice(0, 10));
    importItems(items);
    markChanged();
    setMessage('Sugestões aplicadas ao rascunho. Confira o conteúdo e salve a proposta.');
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || cannotStart || (inline && !dirty)) return;
    const invalid = calculations.findIndex((row) => 'error' in row);
    if (invalid !== -1) {
      const result = calculations[invalid];
      setFormError('Item ' + (invalid + 1) + '. ' + (result && 'error' in result ? result.error : 'Confira a linha.'));
      return;
    }
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const advance = button?.getAttribute('value') === 'continue';
    const items = calculations.flatMap((result) => 'line' in result ? [result.line] : []);
    save.mutate({ id: draftId, title: proposalTitle, revision, items, noticeId,
      referenceDate: referenceDate || null,
      representativeId: effectiveRepresentativeId,
      noticeDeadline,
      requirements: inline ? undefined : requirements,
      selectedDocuments: inline ? undefined : selected.flatMap(({ id, version }) => version ? [{ id, version }] : []),
    }, {
      onSuccess(draft) {
        applyDraft(draft);
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({queryKey:['documentProposal',accountId]});
        void queryClient.invalidateQueries({queryKey:['documentProposals',accountId]});
        void queryClient.invalidateQueries({queryKey:['preparations',accountId]});
        setMessage('Proposta salva.');
        if (advance) onContinue?.();
      },
    });
  }

  const versionsControl = revision > 0 && <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Versões da proposta">
    {(!inline || adaptationId) && <Button type="button" size="sm" variant={versions.originalId ? 'secondary' : 'primary'} disabled={busy}
      aria-pressed={!versions.originalId} onClick={() => void openDraft(originalId)}>Original</Button>}
    {adaptationId ? <Button type="button" size="sm" variant={versions.originalId ? 'primary' : 'secondary'} disabled={busy}
      aria-pressed={Boolean(versions.originalId)} onClick={() => void openDraft(adaptationId)}>Readequada</Button>
      : <Button type="button" size="sm" variant="secondary" disabled={busy || dirty} onClick={makeAdaptation}>
        {adapt.isPending ? 'Criando readequada…' : 'Criar readequada'}
      </Button>}
    {!inline && !adaptationId && dirty && <span className="text-xs text-slate-600 dark:text-slate-300">Salve as alterações para criar a readequada.</span>}
  </div>;
  const itemsGrid = (
    <ProposalItemsGrid quote={inline} items={editor} busy={busy} markChanged={markChanged}>
      {inline && versionsControl}
      {(!inline || !!officialItems.data?.records?.length || officialItems.isError) &&
        <ProposalNoticeItems key={noticeId} noticeId={noticeId} disabled={busy}
          available={MAX_PROPOSAL_ITEMS - (blank ? 0 : lines.length)}
          existing={blank ? [] : lines.map(({ number }) => number)} onImport={importItems} />}
    </ProposalItemsGrid>
  );
  const saveErrors = <>
    {(formError || save.error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{formError || save.error?.message}</p>}
    {save.error instanceof TendersApiError && save.error.status === 409 && <div><Button type="button" size="sm" variant="secondary" disabled={busy}
      onClick={() => void openDraft(draftId)}>Abrir versão salva</Button></div>}
  </>;
  if (inline) {
    if (draftList.isError && !ready) return <LoadError message={draftList.error.message} onRetry={() => void draftList.refetch()} />;
    if (load.isError && !revision) return <LoadError message={load.error.message}
      onRetry={() => { if (load.variables) load.mutate(load.variables, { onSuccess: applyDraft }); }} />;
    if (!ready || load.isPending) return <LoadingBlock label="Abrindo proposta…" />;
    const failure = load.error ?? adapt.error ?? preview.error;
    return <>
      <form onSubmit={saveDraft} className="grid min-w-0 gap-3">
        {visibleDrafts.length > 1 && <Select aria-label="Rascunhos deste edital" value={originalId}
          disabled={busy} onChange={event => void openDraft(event.target.value)}>
          {visibleDrafts.map(draft => <option key={draft.id} value={draft.id}>{draft.title}</option>)}
        </Select>}
        {itemsGrid}
        {cannotStart && <p role="status" className="text-sm">Marque o edital em Vou participar para salvar uma proposta.</p>}
        {failure && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{failure.message}</p>}
        {saveErrors}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" icon={<Eye size={17} aria-hidden />}
            disabled={busy || dirty || !savedDraft}
            onClick={() => savedDraft && preview.mutate(savedDraft)}>
            {preview.isPending ? 'Gerando prévia…' : 'Pré-visualizar'}
          </Button>
          <Button type="submit" disabled={busy || cannotStart || !dirty}>
            {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
          </Button>
        </div>
      </form>
      {preview.data && <AttachmentPreviewDialog title="Prévia da proposta de preços"
        file={preview.data} onClose={() => preview.reset()} />}
    </>;
  }

  const supplierButton = <Button type="button" variant="secondary" size="sm" disabled={busy}
    icon={<FileText size={16} aria-hidden="true" />} onClick={() => setSupplierRegistrationOpen(true)}>
    Ficha Cadastral do Fornecedor
  </Button>;
  return (
    <>
    <Button variant="secondary" size="sm" className="self-start" disabled={busy}
      onClick={async () => { if (await canLeave()) onContinue?.(); }}>
      Voltar ao checklist
    </Button>
    <form onSubmit={saveDraft} className="grid min-w-0 gap-3">
      <section aria-label="Dados da proposta" className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">
        <div className="grid min-w-0 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <Field label="Nome da proposta" htmlFor={idPrefix + '-title'}>
            <Input id={idPrefix + '-title'} className="min-w-0" value={proposalTitle} maxLength={120} required disabled={busy}
              onChange={(event) => { setTitle(event.target.value); markChanged(); }} />
          </Field>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
            <Field label="Minhas propostas" htmlFor={idPrefix + '-saved'}>
              <Select id={idPrefix + '-saved'} className="min-w-0 text-ellipsis" value={revision ? originalId : ''} disabled={busy || !visibleDrafts.length}
                onChange={(event) => void openDraft(event.target.value)}>
                <option value="">Escolher um rascunho</option>
                {visibleDrafts.map((proposal) => <option key={proposal.id} value={proposal.id}>{proposal.title}</option>)}
              </Select>
            </Field>
            <Button type="button" variant="secondary" size="sm" className="whitespace-nowrap" disabled={busy}
              icon={<Plus size={16} aria-hidden="true" />} onClick={() => void newDraft()}>Nova proposta</Button>
          </div>
        </div>
        {draftList.isError && <LoadError message={draftList.error.message} onRetry={() => void draftList.refetch()} retrying={draftList.isFetching} />}
        <div className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 text-sm dark:border-slate-700">
          <div className="min-w-0 flex-[1_1_210px] break-words self-center">
            <Link to={'/acompanhamento?edital=' + noticeId} className="text-brand-700 hover:underline dark:text-brand-300">
              Edital {notice.data?.purchaseNumber || notice.data?.processNumber || noticeId}
            </Link>
            {revision > 0 && !dirty && <Link className="ml-3 text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
              state={origin ? location.state : null}
              to={'/documentos?novo=1&tipo=PROPOSTA_COMERCIAL&preparacao=1&edital=' + noticeId + '&proposta=' + draftId + (origin ? '&origem=documentos&aba=' + origin : '') + (requirementId?'&exigencia='+requirementId:'')+(anonymous?'&anonimo=1':'')+(officialModel?'&oficial='+encodeURIComponent(officialModel)+(officialFile?'&arquivo='+encodeURIComponent(officialFile):''):'')}>Emitir proposta</Link>}
            {notice.data?.agencyName && <p className="text-xs text-slate-600 dark:text-slate-400">{notice.data.agencyName}</p>}
            {currentDeadline && <p className="text-xs text-slate-600 dark:text-slate-300">Encerramento {formatIsoDateTime(currentDeadline)}</p>}
          </div>
          {company.data?.company && <div className="min-w-0 flex-[1_1_245px] break-words self-center">
            <div className="text-xs text-slate-600 dark:text-slate-300">Empresa</div>
            <div>{company.data.company.legalName}</div>
            {company.data.company.document && <div className="text-xs text-slate-600 dark:text-slate-300">{formatCnpj(company.data.company.document)}</div>}
          </div>}
          <div className="min-w-0 flex-[0_1_13rem]">
            <Field label="Representante" htmlFor={idPrefix + '-representative'}>
              <Select id={idPrefix + '-representative'} className="min-w-0 text-ellipsis" value={representative?.id ?? ''} disabled={busy || people.isPending}
                onChange={(event) => { setRepresentativeId(Number(event.target.value) || null); markChanged(); }}>
                <option value="">Selecione</option>
                {representatives.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Select>
            </Field>
          </div>
          {supplierButton}
          {versionsControl}
          {people.isError && <LoadError message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />}
          {company.isError && <LoadError message={company.error.message} onRetry={() => void company.refetch()} retrying={company.isFetching} />}
        </div>
        {adapt.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{adapt.error.message}</p>}
      </section>
      {notice.isError && <LoadError message={notice.error.message} onRetry={() => void notice.refetch()} retrying={notice.isFetching} />}
      {revision === 0 && notice.data && cannotStart && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
        Marque o edital em Vou participar para salvar uma proposta.
      </p>}
      {busy && !ready && <LoadingBlock label="Abrindo proposta…" />}
      {load.isPending && ready && <LoadingBlock label="Abrindo proposta…" />}
      {load.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{load.error.message}</p>}
      {ready && notice.data?.tracking?.status === 'PARTICIPAR'
        && <ProposalAnalysisPanel documents={documents} key={draftId} accountId={accountId} noticeId={noticeId} disabled={busy}
          canConfigureAi={canConfigureAi} representativeId={representative?.id ?? null}
          referenceDate={noticeDeadline === currentDeadline ? referenceDate || currentDeadline?.slice(0, 10) || '' : ''}
          selected={selected} onApply={applyAnalysis} />}
      <div className="grid min-w-0 items-start gap-3 2xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28%)]">
        {itemsGrid}
        <ProposalDocumentsPanel documents={documents} storageAvailable={storageAvailable} disabled={busy} referenceDate={referenceDate}
          noticeDeadline={noticeDeadline} currentDeadline={currentDeadline} requirements={requirements} selected={selected}
          onReferenceDate={(value) => { setReferenceDate(value); setSavedDeadline(currentDeadline); markChanged(); }}
          onConfirmDeadline={() => { setReferenceDate(currentDeadline?.slice(0, 10) ?? referenceDate); setSavedDeadline(currentDeadline); markChanged(); }}
          onRequirements={(value) => { setRequirements(value); markChanged(); }}
          onSelection={(value) => { setSelected(value); markChanged(); }} />
      </div>
      {saveErrors}
      {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 py-2.5 dark:border-slate-700 dark:bg-slate-900">
        <Button type="submit" variant="secondary" disabled={busy || cannotStart}>Salvar proposta</Button>
        <Button type="submit" value="continue" disabled={busy || cannotStart}>
          {save.isPending ? 'Salvando…' : 'Salvar e voltar ao checklist'}
        </Button>
      </div>
    </form>
    {supplierRegistrationOpen && <SupplierRegistrationDialog onClose={() => setSupplierRegistrationOpen(false)} />}
    </>
  );
}
