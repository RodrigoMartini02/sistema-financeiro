import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { addCalendarDays } from '../collector/dates';
import { DOCUMENT_PAGE_NAMES, findDocumentType, isDeclaration, isPrivateDocument, type DocumentTypeDefinition } from '../domains';
import type { AnalyzedRequirement, ProposalAnalysisResult, ProposalSource } from './proposalAnalysisTypes';
import type { DocumentView } from './vaultDocuments';

export interface ChecklistItem {
  id: string;
  label: string;
  type: string | null;
  category: string;
  phase: string;
  lot: string;
  due: string;
  reference: string;
  condition: string;
  notes: string;
  signature: boolean;
  anonymous: boolean;
  officialModel: string;
  maxAgeDays: number | null;
  scope: 'current' | 'future' | 'excluded' | 'evaluate';
  files: number[];
  manual?: boolean;
  edited?: boolean;
  source?: AnalyzedRequirement;
  change?: 'Nova' | 'Alterada' | 'Removida';
  removed?: boolean;
  review?: { by: number; at: string; versions: string[] };
  signed?: string[];
  detached?: boolean;
  personId?: number | null;
  year?: number | null;
}
export interface Preparation {
  items: ChecklistItem[];
  sources: ProposalSource[];
  analysis?: string;
  complete: boolean;
  validated?: boolean;
  ready?: boolean;
  noticeVersion: string;
  provider?: string;
}
type Catalog = readonly DocumentTypeDefinition[];
export type Candidate = DocumentView & { requirementId?: string; outdated?: boolean; proposalId?: string | null };
export type WorkFile = { id: string; type: string | null; requirementId: string | null; title: string };
/** O grupo da exigência: a página do tipo da conta ou, sem tipo, a página sugerida pela análise. */
export function categoryOf(type: string | null, catalog: Catalog, suggested?: AnalyzedRequirement['suggestedType']) {
  const page = findDocumentType(catalog, type)?.page ?? suggested?.page;
  return page && page !== 'orcamento' ? DOCUMENT_PAGE_NAMES[page] : 'Obrigações complementares';
}
export function newRequirement(label: string, type: string | null, catalog: Catalog): ChecklistItem {
  return {
    id: randomUUID(),
    label,
    type,
    category: categoryOf(type, catalog),
    phase: '',
    lot: '',
    due: '',
    reference: '',
    condition: '',
    notes: '',
    signature: isDeclaration(findDocumentType(catalog, type)),
    anonymous: false,
    officialModel: '',
    maxAgeDays: null,
    scope: 'current',
    files: [],
  };
}

function fromAnalysis(row: AnalyzedRequirement, catalog: Catalog) {
  const item = { ...newRequirement(row.label, row.type, catalog), category: categoryOf(row.type, catalog, row.suggestedType) };
  const phase = row.phase ?? '';
  const future = /vencedor|contratação|execução contratual|adjudicação/i.test(phase);
  return {
    ...item,
    source: row,
    phase,
    condition: row.condition ?? '',
    signature: row.signature ?? item.signature,
    lot: row.lot ?? '',
    due: row.due ?? '',
    anonymous: !!row.anonymous,
    officialModel: row.officialModel ?? '',
    maxAgeDays: row.maxAgeDays,
    reference: row.evidence.clause ?? '',
    scope: future ? 'future' : row.condition || row.lot || !row.evidence.verified ? 'evaluate' : 'current',
  } satisfies ChecklistItem;
}

// Não usar a posição na lista como identidade: uma errata pode reordenar as cláusulas.
export function mergeAnalysis(state: Preparation, result: ProposalAnalysisResult, catalog: Catalog) {
  const remaining = new Set(state.items.filter((i) => i.source));
  const next: ChecklistItem[] = state.items.filter((i) => !i.source);
  for (const row of result.requirements) {
    const fresh = fromAnalysis(row, catalog);
    const candidates = [...remaining].filter(
      (i) => i.source?.type === row.type && (i.source.lot ?? '') === (row.lot ?? ''),
    );
    const exact = candidates.find((i) => isDeepStrictEqual(i.source, row));
    const similar = candidates.filter(
      (i) =>
        i.source?.label === row.label || (row.evidence.clause && i.source?.evidence.clause === row.evidence.clause),
    );
    const sameLabel = candidates.filter((item) => item.source?.label === row.label);
    const old = exact ?? (sameLabel.length === 1 ? sameLabel[0] : similar.length === 1 ? similar[0] : undefined);
    if (!old) {
      next.push({ ...fresh, change: state.analysis ? 'Nova' : undefined });
      continue;
    }
    remaining.delete(old);
    const source = result.sources.find((s) => s.id === row.evidence.source);
    const previous = state.sources.find((s) => s.id === old.source?.evidence.source);
    if (exact && !old.removed && source?.contentHash === previous?.contentHash) {
      next.push({ ...old, change: undefined });
      continue;
    }
    next.push({
      ...fresh,
      ...(old.edited ? old : {}),
      id: old.id,
      notes: old.notes,
      files: old.files,
      source: row,
      review: undefined,
      signed: undefined,
      removed: false,
      change: 'Alterada',
      scope: 'evaluate',
      anonymous: fresh.anonymous || old.anonymous,
      officialModel: fresh.officialModel || old.officialModel,
    });
  }
  for (const old of remaining) {
    next.push({
      ...old,
      change: result.complete ? 'Removida' : 'Alterada',
      review: undefined,
      removed: result.complete && !old.edited,
      scope: 'evaluate',
    });
  }
  state.items = next;
  state.sources = result.sources;
  state.complete = result.complete;
  state.validated = false;
  state.ready = false;
}

/** A exigência pede um documento cuja conta ainda não tem tipo: a análise sugeriu criar um. */
export function typeToCreate(item: ChecklistItem, catalog: Catalog) {
  if (item.type && findDocumentType(catalog, item.type)) return null;
  return item.source?.suggestedType ?? null;
}

export function evaluate(item: ChecklistItem, all: Candidate[], drafts: WorkFile[], deadline: string, catalog: Catalog) {
  const type = findDocumentType(catalog, item.type);
  const date = item.due || deadline;
  const matches = all.filter(
    (f) =>
      (f.type === item.type || (!item.type && f.requirementId === item.id)) &&
      f.current &&
      !f.supersededAt &&
      (!f.requirementId || f.requirementId === item.id) &&
      (!item.personId || f.personId === item.personId) &&
      (!item.year || item.year === f.accountingYear),
  );
  const specific = matches.filter((f) => f.requirementId === item.id);
  const candidates = specific.length ? specific : matches;
  const draft =
    drafts.find((d) => d.requirementId === item.id) ??
    drafts.find((d) => item.type && d.type === item.type && !d.requirementId);
  const selected = item.files.map((id) => all.find((f) => f.id === id)).filter((x): x is Candidate => !!x);
  const auto =
    !item.detached &&
    candidates.length === 1 &&
    (specific.length ||
      (type && (!isPrivateDocument(type) || item.personId))) &&
    (!item.officialModel || specific.length);
  const files = item.files.length ? selected : auto ? candidates : [];
  const versions = files.map((f) => f.id + ':' + f.version);
  const signature =
    item.signature &&
    files.some(
      (f, i) => !(isDeclaration(findDocumentType(catalog, f.type)) && f.signatureConfirmedAt) && !item.signed?.includes(versions[i] ?? ''),
    );
  const checked = !!item.review && JSON.stringify(item.review.versions) === JSON.stringify(versions);
  // Documentos de pessoa, atestados e contábeis dependem de titular, contrato ou exercício: sempre pedem conferência.
  const special = !!type && (type.owner === 'PESSOA' || type.linksContract || type.accountingYear);
  const missingType = typeToCreate(item, catalog);
  function status() {
    if (item.removed || item.scope === 'excluded') return 'Não aplicável';
    if (item.scope === 'future') return 'Exigência futura';
    if (item.scope === 'evaluate') return 'Necessita conferência';
    if (!files.length && !item.type && !item.signature && item.notes && !item.files.length)
      return checked ? 'Conferido' : 'Necessita conferência';
    if (!files.length && missingType) return 'Tipo a criar';
    if (!files.length) return draft ? 'Rascunho' : candidates.length ? 'Necessita conferência' : 'Pendente';
    if (
      selected.length !== item.files.length ||
      files.some(
        (f) =>
          !f.current ||
          f.supersededAt ||
          (item.type && f.type !== item.type) ||
          (item.personId && f.personId !== item.personId) ||
          (item.year && item.year !== f.accountingYear),
      )
    )
      return 'Revisão necessária';
    if (files.some((f) => f.outdated)) return 'Proposta desatualizada';
    if (files.some((f) => f.validUntil && f.validUntil < date)) return 'Vencido';
    if (
      files.some(
        (f) =>
          (f.issuedOn && f.issuedOn > date) ||
          (item.maxAgeDays !== null && (!f.issuedOn || addCalendarDays(f.issuedOn, item.maxAgeDays) < date)),
      )
    )
      return 'Fora do prazo de emissão';
    if (signature) return 'Assinatura pendente';
    if (checked) return 'Conferido';
    if (
      special ||
      !type ||
      (type.validityRequired && files.some((f) => !f.validUntil)) ||
      item.officialModel ||
      item.review ||
      (item.source && !item.source.evidence.verified) ||
      files.some((f) => f.reviewOn && f.reviewOn < date)
    )
      return 'Necessita conferência';
    return 'Disponível';
  }
  return { item, files, versions, draft, status: status(), candidates, missingType };
}
export function progress(rows: ReturnType<typeof evaluate>[], coverage: boolean) {
  const active = rows.filter((r) => !r.item.removed && r.item.scope !== 'future' && r.item.scope !== 'excluded');
  const pending = active.filter((r) => r.status !== 'Conferido');
  const done = active.length - pending.length;
  const canFinish = coverage && active.length > 0 && !pending.length;
  return {
    total: active.length,
    done,
    canFinish,
    percent: canFinish ? 100 : Math.min(99, Math.floor((done * 100) / (active.length || 1))),
    pending: pending.map((r) => r.item.label + ' — ' + r.status),
  };
}
