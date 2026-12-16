import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Field, Input, Select, Textarea } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { MAX_PROPOSAL_ITEMS, priceProposalLine, type ProposalLine } from '../../../api/src/services/proposalPricing';
import { createProposalAdaptation, fetchProposalDraft, fetchProposalDrafts, fetchProposalNotices, saveProposalDraft, type ProposalDraft,
  type ProposalDocument, type ProposalRequirement } from '../services/proposalDraftService';
import { fetchNotice, fetchProposalNoticeItems } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { TendersApiError } from '../services/tendersApiError';
import type { NoticeItem } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { LoadError, LoadingBlock } from './LoadStates';
import { ProposalDocumentsPanel } from './ProposalDocumentsPanel';
import { ProposalNoticeItems } from './ProposalNoticeItems';
import { SupplierRegistrationDialog } from './SupplierRegistrationDialog';
import { ProposalAnalysisPanel } from './ProposalAnalysisPanel';
import { useCompanyProfile } from '../hooks/useCompanyProfile';
import { useVaultPeople } from '../hooks/useVault';
import { formatCnpj } from '@ui/utils/brazilDocuments';

type NumericField = 'quantity' | 'unitPrice' | 'discount' | 'total';
type TextField = 'number' | 'description' | 'unit';
type EditorLine = Omit<ProposalLine, NumericField> & Record<NumericField, string> & { key: string };

const COLUMNS = [
  ['number', 'Item', 'w-14'], ['description', 'Descrição', ''], ['unit', 'Unidade', 'w-20'],
  ['quantity', 'Quantidade', 'w-24'], ['unitPrice', 'Valor unitário', 'w-28'],
  ['discount', 'Desconto (%)', 'w-24'], ['total', 'Valor total', 'w-28'],
] as const;
const TEXT_LIMITS = { number: 20, description: 1200, unit: 32 };
const DECIMALS = { quantity: [12, 6], unitPrice: [12, 6], discount: [3, 6], total: [12, 2] } as const;
const AMOUNT_FORMAT = new Intl.NumberFormat('pt-BR');

function emptyLine(number: string): EditorLine {
  return {
    key: crypto.randomUUID(), number, description: '', unit: '',
    quantity: '', unitPrice: '', discount: '', total: '', basis: 'price',
  };
}

function localized(value: string | null): string {
  return (value ?? '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
}

function asEditorLine(item: ProposalLine): EditorLine {
  return {
    ...item, key: crypto.randomUUID(), quantity: localized(item.quantity), unitPrice: localized(item.unitPrice),
    discount: localized(item.discount), total: localized(item.total),
  };
}

function canonicalInput(raw: string, field: NumericField): string | null | undefined {
  let value = raw.trim();
  if (!value) return null;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d*)?$/.test(value)) value = value.replace(/\./g, '');
  value = value.replace(',', '.');
  if (value.startsWith('.')) value = '0' + value;
  if (value.endsWith('.')) value = value.slice(0, -1);
  const [wholeLimit, fractionLimit] = DECIMALS[field];
  const [whole = '', fraction = ''] = value.split('.');
  if (!/^\d+(?:\.\d+)?$/.test(value) || whole.length > wholeLimit || fraction.length > fractionLimit) return undefined;
  return value;
}

function evaluateLine(item: EditorLine) {
  const quantity = canonicalInput(item.quantity, 'quantity');
  const discount = canonicalInput(item.discount, 'discount');
  const unitPrice = canonicalInput(item.unitPrice, 'unitPrice');
  const total = canonicalInput(item.total, 'total');
  if (quantity === undefined || discount === undefined || (item.basis === 'price' ? unitPrice === undefined : total === undefined)) {
    return { error: 'Confira os valores e a quantidade.' } as const;
  }
  return priceProposalLine({
    number: item.number, description: item.description, unit: item.unit, basis: item.basis,
    quantity, discount, unitPrice: unitPrice ?? null, total: total ?? null,
  });
}

function formatCents(cents: bigint): string {
  return 'R$ ' + AMOUNT_FORMAT.format(cents / 100n) + ',' + (cents % 100n).toString().padStart(2, '0');
}

export function ProposalDraftsTab({ accountId, active, requestedNoticeId, canConfigureAi, onSelectNotice, onContinue,contextual=false,requirementId,anonymous,officialModel,officialFile }: {
  accountId: number;
  active: boolean;
  requestedNoticeId: number | null;
  canConfigureAi: boolean;
  onSelectNotice: (id: number | null) => void;
  onContinue: () => void;
  contextual?:boolean;requirementId?:string;anonymous?:boolean;officialModel?:string;officialFile?:string|null;
}) {
  const idPrefix = useId();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const key = ['tenders', 'proposal-drafts', accountId] as const;
  const draftList = useQuery({ queryKey: key, queryFn: ({ signal }) => fetchProposalDrafts(signal), enabled: active });
  const linkedNotices = useQuery({
    queryKey: ['tenders', 'proposal-notices', accountId], queryFn: ({ signal }) => fetchProposalNotices(signal),
    enabled: active, refetchOnMount: 'always',
  });
  const initialDraft = useRef(false);
  const [ready, setReady] = useState(!requestedNoticeId);
  const [draftId, setDraftId] = useState<string>(() => crypto.randomUUID());
  const [revision, setRevision] = useState(0);
  const [versions, setVersions] = useState<Pick<ProposalDraft, 'originalId' | 'adaptationId'>>({});
  const [title, setTitle] = useState<string | null>(requestedNoticeId ? null : 'Nova proposta');
  const [noticeId, setNoticeId] = useState(requestedNoticeId);
  const [referenceDate, setReferenceDate] = useState('');
  const [representativeId, setRepresentativeId] = useState<number | null>();
  const [savedDeadline, setSavedDeadline] = useState<string | null | undefined>(undefined);
  const [loadedDeadline, setLoadedDeadline] = useState<string | null>(null);
  const [hasSavedDocuments, setHasSavedDocuments] = useState(false);
  const [supplierRegistrationOpen, setSupplierRegistrationOpen] = useState(false);
  const [requirements, setRequirements] = useState<ProposalRequirement[]>([]);
  const [selected, setSelected] = useState<ProposalDocument[]>([]);
  const [lines, setLines] = useState(() => [emptyLine('1')]);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [removed, setRemoved] = useState<{ line: EditorLine; position: number } | null>(null);
  const load = useMutation({ mutationFn: (id: string) => fetchProposalDraft(id) });
  const save = useMutation({ mutationFn: saveProposalDraft });
  const adapt = useMutation({ mutationFn: createProposalAdaptation });
  const people = useVaultPeople(active && noticeId !== null);
  const company = useCompanyProfile(active && noticeId !== null);
  const representatives = people.data?.items.filter(({ roles }) => roles.includes('REPRESENTANTE_LEGAL') || roles.includes('PROCURADOR')) ?? [];
  const effectiveRepresentativeId = representativeId === undefined
    ? (representatives.length === 1 ? representatives[0]?.id ?? null : null) : representativeId;
  const representative = representatives.find(({ id }) => id === effectiveRepresentativeId);
  const notice = useQuery({
    queryKey: tendersQueryKeys.notice(noticeId ?? 0),
    queryFn: () => fetchNotice(noticeId!),
    enabled: active && noticeId !== null,
  });
  const noticeName = notice.data?.purchaseNumber
    ? 'Proposta · ' + notice.data.purchaseNumber + (notice.data.agencyName ? ' · ' + notice.data.agencyName : '')
    : noticeId ? 'Proposta · Edital ' + noticeId : 'Nova proposta';
  const proposalTitle = title ?? noticeName.slice(0, 120);
  const currentDeadline = notice.data ? notice.data.proposalClosesAt : loadedDeadline;
  const noticeDeadline = savedDeadline === undefined ? currentDeadline : savedDeadline;
  const showDocuments = noticeId !== null || hasSavedDocuments;
  const visibleDrafts = (draftList.data ?? []).filter((draft) => !requestedNoticeId || draft.noticeId === requestedNoticeId);
  const cannotStart = noticeId !== null && revision === 0 && (!notice.data || notice.data.tracking?.status !== 'PARTICIPAR');
  const busy = load.isPending || save.isPending || adapt.isPending || (!ready && !draftList.isError);
  const originalId = versions.originalId ?? draftId;
  const adaptationId = versions.originalId ? draftId
    : versions.adaptationId ?? visibleDrafts.find((draft) => draft.id === originalId)?.adaptationId;
  const calculations = lines.map(evaluateLine);
  const total = calculations.reduce((sum, row) => sum + ('cents' in row ? row.cents : 0n), 0n);

  function applyDraft(draft: ProposalDraft) {
    setDraftId(draft.id);
    setRevision(draft.revision);
    setVersions({ originalId: draft.originalId, adaptationId: draft.adaptationId });
    setTitle(draft.title || null);
    setNoticeId(draft.noticeId ?? null);
    setReferenceDate(draft.referenceDate ?? '');
    setRepresentativeId(draft.representativeId ?? (draft.revision === 0 ? undefined : null));
    setSavedDeadline(draft.revision ? draft.noticeDeadline ?? null : undefined);
    setLoadedDeadline(draft.currentDeadline ?? null);
    setRequirements(draft.requirements ?? []);
    setSelected(draft.selectedDocuments ?? []);
    setHasSavedDocuments(Boolean(draft.selectedDocuments?.length || draft.requirements?.length));
    setLines(draft.items.length ? draft.items.map(asEditorLine) : [emptyLine('1')]);
    setRemoved(null);
    setDirty(false);
    setMessage('');
    setFormError('');
  }

  useEffect(() => {
    if (!requestedNoticeId || initialDraft.current || !draftList.data || draftList.isFetching) return;
    initialDraft.current = true;
    const chosen=new URLSearchParams(window.location.search).get('proposta');
    const latest = draftList.data.find(d=>d.noticeId===requestedNoticeId&&(d.id===chosen||d.adaptationId===chosen))??draftList.data.find((draft) => draft.noticeId === requestedNoticeId);
    if (!latest) {
      setReady(true);
      return;
    }
    load.mutate(chosen && latest.adaptationId===chosen?chosen:latest.id, { onSuccess: applyDraft, onSettled: () => setReady(true) });
  }, [requestedNoticeId, draftList.data, draftList.isFetching, load.mutate]);

  async function canLeave(): Promise<boolean> {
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
    applyDraft({ id: crypto.randomUUID(), revision: 0, title: noticeId ? '' : 'Nova proposta',
      noticeId, updatedAt: '', items: [] });
  }

  function markChanged() {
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

  function editLine(key: string, field: NumericField | TextField, value: string) {
    markChanged();
    setLines((rows) => rows.map((row) => row.key === key
      ? { ...row, [field]: value, basis: field === 'unitPrice' ? 'price' : field === 'total' ? 'total' : row.basis }
      : row));
  }

  function addLine() {
    if (lines.length >= MAX_PROPOSAL_ITEMS) return;
    markChanged();
    let number = lines.length + 1;
    const existing = new Set(lines.map((line) => line.number));
    while (existing.has(String(number))) number++;
    const line = emptyLine(String(number));
    setLines((rows) => [...rows, line]);
    requestAnimationFrame(() => document.getElementById(idPrefix + line.key + '-number')?.focus());
  }

  const blank = lines.length === 1 && lines[0]?.number === '1'
    && !lines[0].description && !lines[0].unit && !lines[0].quantity && !lines[0].unitPrice && !lines[0].discount && !lines[0].total;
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
    queryFn: ({ signal }) => fetchProposalNoticeItems(noticeId!, signal),
    enabled: active && ready && noticeId !== null && revision === 0 && !cannotStart && !dirty,
  });
  useEffect(() => {
    if (busy || dirty || !blank || revision !== 0 || cannotStart || !officialItems.data || autoImported.current === draftId) return;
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
    if (busy || cannotStart) return;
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
      ...(showDocuments ? {
        referenceDate: referenceDate || null,
        representativeId: effectiveRepresentativeId,
        noticeDeadline,
        requirements,
        selectedDocuments: selected.flatMap(({ id, version }) => version ? [{ id, version }] : []),
      } : {}),
    }, {
      onSuccess(draft) {
        applyDraft(draft);
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({queryKey:['documentProposal',accountId]});
        void queryClient.invalidateQueries({queryKey:['documentProposals',accountId]});
        void queryClient.invalidateQueries({queryKey:['preparations',accountId]});
        setMessage('Proposta salva.');
        if (advance) onContinue();
      },
    });
  }

  const rowFieldClass = 'h-9 w-full rounded-lg border border-slate-200 bg-transparent px-2 text-sm outline-none focus:border-brand-600 dark:border-slate-600';
  const supplierButton = <Button type="button" variant="secondary" size="sm" disabled={busy}
    icon={<FileText size={16} aria-hidden="true" />} onClick={() => setSupplierRegistrationOpen(true)}>
    Ficha Cadastral do Fornecedor
  </Button>;
  return (
    <>
    {contextual&&<Button variant="secondary" size="sm" className="self-start" disabled={busy} onClick={async()=>{if(await canLeave())onContinue()}}>Voltar ao checklist</Button>}
    <form onSubmit={saveDraft} className="grid min-w-0 gap-3">
      <section aria-label="Dados da proposta" className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">
        <div className="grid min-w-0 items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
          {!contextual&&<Field label="Editais em Vou participar" htmlFor={idPrefix + '-notice'}>
            <Select id={idPrefix + '-notice'} className="min-w-0 text-ellipsis" value={requestedNoticeId ?? ''} disabled={busy && ready}
              onChange={(event) => {
                const next = Number(event.target.value) || null;
                void canLeave().then((leave) => { if (leave) onSelectNotice(next); });
              }}>
              <option value="">Todas as propostas</option>
              {requestedNoticeId && !linkedNotices.data?.some(({ id }) => id === requestedNoticeId)
                && <option value={requestedNoticeId}>{notice.data?.purchaseNumber || 'Edital ' + requestedNoticeId}</option>}
              {linkedNotices.data?.map(({ id, number, agency, deadline }) => <option key={id} value={id}>
                {[number || 'Edital ' + id, agency, deadline && formatIsoDateTime(deadline)].filter(Boolean).join(' · ')}
              </option>)}
            </Select>
          </Field>}
          <Field label="Nome da proposta" htmlFor={idPrefix + '-title'}>
            <Input id={idPrefix + '-title'} className="min-w-0" value={proposalTitle} maxLength={120} required disabled={busy}
              onChange={(event) => { setTitle(event.target.value); markChanged(); }} />
          </Field>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:col-span-2 xl:col-span-1">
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
        {linkedNotices.isError && <LoadError message={linkedNotices.error.message} onRetry={() => void linkedNotices.refetch()} retrying={linkedNotices.isFetching} />}
        {draftList.isError && <LoadError message={draftList.error.message} onRetry={() => void draftList.refetch()} retrying={draftList.isFetching} />}
        <div className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 text-sm dark:border-slate-700">
          {noticeId !== null && <>
            <div className="min-w-0 flex-[1_1_210px] break-words self-center">
              <Link to={'/acompanhamento?edital=' + noticeId} className="text-brand-700 hover:underline dark:text-brand-300">
                Edital {notice.data?.purchaseNumber || notice.data?.processNumber || noticeId}
              </Link>
              {revision > 0 && !dirty && <Link className="ml-3 text-sm font-medium text-teal-700 hover:underline dark:text-teal-300"
                to={'/documentos?novo=1&tipo=PROPOSTA_COMERCIAL&preparacao=1&edital=' + noticeId + '&proposta=' + draftId+(requirementId?'&exigencia='+requirementId:'')+(anonymous?'&anonimo=1':'')+(officialModel?'&oficial='+encodeURIComponent(officialModel)+(officialFile?'&arquivo='+encodeURIComponent(officialFile):''):'')}>Emitir proposta</Link>}
              {notice.data?.agencyName && <p className="text-xs text-slate-600 dark:text-slate-400">{notice.data.agencyName}</p>}
              {currentDeadline && <p className="text-xs text-slate-500">Encerramento {formatIsoDateTime(currentDeadline)}</p>}
            </div>
            {company.data?.company && <div className="min-w-0 flex-[1_1_245px] break-words self-center">
              <div className="text-xs text-slate-500">Empresa</div>
              <div>{company.data.company.legalName}</div>
              {company.data.company.document && <div className="text-xs text-slate-500">{formatCnpj(company.data.company.document)}</div>}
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
          </>}
          {supplierButton}
          {revision > 0 && <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Versões da proposta">
            <Button type="button" size="sm" variant={versions.originalId ? 'secondary' : 'primary'} disabled={busy}
              aria-pressed={!versions.originalId} onClick={() => void openDraft(originalId)}>Original</Button>
            {adaptationId ? <Button type="button" size="sm" variant={versions.originalId ? 'primary' : 'secondary'} disabled={busy}
              aria-pressed={Boolean(versions.originalId)} onClick={() => void openDraft(adaptationId)}>Readequada</Button>
              : <Button type="button" size="sm" variant="secondary" disabled={busy || dirty} onClick={makeAdaptation}>
                {adapt.isPending ? 'Criando readequada…' : 'Criar readequada'}
              </Button>}
            {!adaptationId && dirty && <span className="text-xs text-slate-500">Salve as alterações para criar a readequada.</span>}
          </div>}
          {people.isError && <LoadError message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />}
          {company.isError && <LoadError message={company.error.message} onRetry={() => void company.refetch()} retrying={company.isFetching} />}
        </div>
        {adapt.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{adapt.error.message}</p>}
      </section>
      {noticeId !== null && notice.isError && <LoadError message={notice.error.message} onRetry={() => void notice.refetch()} retrying={notice.isFetching} />}
      {noticeId !== null && revision === 0 && notice.data && cannotStart && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
        Marque o edital em Vou participar para salvar uma proposta.
      </p>}
      {busy && !ready && <LoadingBlock label="Abrindo proposta…" />}
      {load.isPending && ready && <LoadingBlock label="Abrindo proposta…" />}
      {load.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{load.error.message}</p>}
      {active && ready && noticeId !== null && notice.data?.tracking?.status === 'PARTICIPAR'
        && <ProposalAnalysisPanel key={draftId} accountId={accountId} noticeId={noticeId} disabled={busy}
          canConfigureAi={canConfigureAi} representativeId={representative?.id ?? null}
          referenceDate={noticeDeadline === currentDeadline ? referenceDate || currentDeadline?.slice(0, 10) || '' : ''}
          selected={selected} onApply={applyAnalysis} />}
      <div className={`grid min-w-0 items-start gap-3${showDocuments ? ' 2xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28%)]' : ''}`}>
        <section aria-labelledby={idPrefix + '-items'} className="min-w-0 rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
            <h2 id={idPrefix + '-items'} className="text-sm font-medium">Itens da proposta</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" disabled={busy || lines.length >= MAX_PROPOSAL_ITEMS}
                onClick={addLine} icon={<Plus size={16} aria-hidden="true" />}>Adicionar item</Button>
              {noticeId !== null && <ProposalNoticeItems key={noticeId} noticeId={noticeId} disabled={busy}
                available={MAX_PROPOSAL_ITEMS - (blank ? 0 : lines.length)}
                existing={blank ? [] : lines.map(({ number }) => number)} onImport={importItems} />}
              {removed && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
                setLines((rows) => [...rows.slice(0, removed.position), removed.line, ...rows.slice(removed.position)]);
                setRemoved(null);
                markChanged();
              }}>Desfazer remoção</Button>}
            </div>
          </div>
          <div role="region" aria-label="Grade de itens editáveis" tabIndex={0}
            className="max-h-[min(60vh,34rem)] min-w-0 overflow-auto border-y border-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 dark:border-slate-700">
            <table aria-label="Itens da proposta" className="w-full min-w-[740px] table-fixed border-collapse text-left">
              <colgroup>
                {COLUMNS.map(([field, , width]) => <col key={field} className={width} />)}
                <col className="w-10" />
              </colgroup>
              <thead className="sticky top-0 z-[1] bg-slate-50 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                <tr>{COLUMNS.map(([field, label]) => <th key={field} scope="col"
                  className={`whitespace-nowrap px-2.5 py-2.5 font-medium${field in DECIMALS ? ' text-right' : ''}`}>{label}</th>)}
                  <th scope="col"><span className="sr-only">Ações</span></th></tr>
              </thead>
              <tbody>
                {lines.map((item, index) => {
                  const result = calculations[index];
                  const resolved = result && 'line' in result ? result.line : undefined;
                  return (
                    <tr key={item.key} className="border-t border-slate-200 dark:border-slate-700">
                      {COLUMNS.map(([field, label], column) => {
                        const value = field === 'unitPrice' && item.basis === 'total' && resolved?.unitPrice !== null && resolved?.unitPrice !== undefined
                          ? localized(resolved.unitPrice) : field === 'total' && item.basis === 'price' ? localized(resolved?.total ?? null) : item[field];
                        const input = {
                          id: idPrefix + item.key + '-' + field,
                          'aria-label': label + ', linha ' + (index + 1),
                          disabled: busy,
                          value,
                          onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
                            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                            event.preventDefault();
                            const next = COLUMNS[column + 1];
                            const nextRow = lines[index + 1];
                            if (next) document.getElementById(idPrefix + item.key + '-' + next[0])?.focus();
                            else if (nextRow) document.getElementById(idPrefix + nextRow.key + '-number')?.focus();
                            else addLine();
                          },
                        };
                        return <td key={field} className="px-1 py-1 align-top">
                          {field === 'description'
                            ? <Textarea {...input} rows={1} maxLength={1200} className={rowFieldClass + ' min-h-9 resize-y align-middle !py-1.5'} onChange={(event) => editLine(item.key, field, event.target.value)} />
                            : <input {...input} inputMode={field in DECIMALS ? 'decimal' : undefined}
                              maxLength={field in TEXT_LIMITS ? TEXT_LIMITS[field as TextField] : 28}
                              className={rowFieldClass + (field in DECIMALS ? ' text-right tabular-nums' : '')}
                              onChange={(event) => editLine(item.key, field, event.target.value)} />}
                        </td>;
                      })}
                      <td className="px-1 py-1">
                        <Button type="button" size="icon" variant="ghost" aria-label={'Remover item ' + (index + 1)} disabled={busy}
                          onClick={() => {
                            markChanged();
                            setRemoved({ line: item, position: index });
                            setLines((rows) => rows.filter((row) => row.key !== item.key));
                          }} icon={<Trash2 size={15} aria-hidden="true" />} />
                      </td>
                    </tr>
                  );
                })}
                {!lines.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-sm text-slate-500">Adicione um item para montar a proposta.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-end gap-3 px-3 py-2.5 sm:px-4">
            <span className="text-xs text-slate-500">Total da proposta</span>
            <output className="text-sm tabular-nums" aria-label="Total da proposta">{formatCents(total)}</output>
          </div>
        </section>
        {showDocuments && <ProposalDocumentsPanel noticeId={noticeId} disabled={busy} referenceDate={referenceDate}
          noticeDeadline={noticeDeadline} currentDeadline={currentDeadline} requirements={requirements} selected={selected}
          onReferenceDate={(value) => { setReferenceDate(value); setSavedDeadline(currentDeadline); markChanged(); }}
          onConfirmDeadline={() => { setReferenceDate(currentDeadline?.slice(0, 10) ?? referenceDate); setSavedDeadline(currentDeadline); markChanged(); }}
          onRequirements={(value) => { setRequirements(value); markChanged(); }}
          onSelection={(value) => { setSelected(value); markChanged(); }} />}
      </div>
      {(formError || save.error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{formError || save.error?.message}</p>}
      {save.error instanceof TendersApiError && save.error.status === 409 && <div><Button type="button" size="sm" variant="secondary" disabled={busy}
        onClick={() => void openDraft(draftId)}>Abrir versão salva</Button></div>}
      {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-slate-50 py-2.5 dark:border-slate-700 dark:bg-slate-900">
        <Button type="submit" variant="secondary" disabled={busy || cannotStart}>Salvar proposta</Button>
        {(noticeId === null||contextual) && <Button type="submit" value="continue" disabled={busy}>{save.isPending ? 'Salvando…' : contextual?'Salvar e voltar ao checklist':'Salvar e continuar'}</Button>}
      </div>
    </form>
    {supplierRegistrationOpen && <SupplierRegistrationDialog onClose={() => setSupplierRegistrationOpen(false)} />}
    </>
  );
}
