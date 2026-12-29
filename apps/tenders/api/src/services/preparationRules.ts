import { randomUUID } from 'node:crypto';
import { addCalendarDays } from '../collector/dates';
import {
  DEFAULT_DOCUMENT_VALIDITY_DAYS, JOINT_DECLARATION_TYPE, findDocumentType, isAccountingDocument, isDeclaration, isPersonalDocument,
  type DocumentGroup, type DocumentTypeDefinition,
} from '../domains';
import { fitsCompany, type CompanyFacts } from './companyFit';
import { lettersOf } from './noticeExcerpts';
import { sortByNotice } from './preparationOrder';
import type { AnalyzedNotice, AnalyzedRequirement, ProposalSource, SuggestedDocumentType } from './proposalAnalysisTypes';
import type { DocumentView } from './vaultDocuments';

// De/para do edital: para cada exigência, que arquivo da empresa atende, que sinal ela recebe e o que falta fazer. Funções
// puras, sem banco. O sinal bom quer dizer "tem e está válido", nunca "habilitado": quem confere é a pessoa.

/** O que a pessoa pode mudar numa exigência. */
export interface RequirementFields {
  label: string;
  type: string | null;
  /** A aba da exigência sem tipo; com tipo, vale a aba dele. */
  page?: DocumentGroup;
  /** O número do item no edital. */
  reference: string;
  condition: string;
  notes: string;
  officialModel: string;
  maxAgeDays: number | null;
  fiscalYears?: number | null;
  /** `portal`: a declaração é marcada no sistema da licitação, sem arquivo. */
  channel?: 'file' | 'portal';
  /** `evaluate` só existe nas preparações antigas e vale como `current`. */
  scope: 'current' | 'future' | 'excluded' | 'evaluate';
}

export interface ChecklistItem extends RequirementFields {
  id: string;
  /** Os arquivos que a pessoa escolheu; vazio, vale a escolha automática. */
  files: number[];
  manual?: boolean;
  /** Os campos que a pessoa mudou: a releitura do edital não mexe neles. */
  edits?: (keyof RequirementFields)[];
  /** Preparações antigas: mudou alguma coisa, sem dizer o quê. */
  edited?: boolean;
  source?: AnalyzedRequirement;
  /** O que a última leitura mudou, até alguém conferir. */
  change?: 'Nova' | 'Alterada' | 'Removida';
  /** Saiu do edital na última leitura. */
  removed?: boolean;
  review?: { by: number; at: string; versions: string[] };
  /** Preparações antigas: o documento não pode identificar a empresa. */
  anonymous?: boolean;
}

export interface Preparation {
  items: ChecklistItem[];
  sources: ProposalSource[];
  notices?: AnalyzedNotice[];
  analysis?: string;
  complete: boolean;
  validated?: boolean;
  noticeVersion: string;
  provider?: string;
}

type Catalog = readonly DocumentTypeDefinition[];
/** `requirementId`: a exigência para a qual o documento foi criado no editor. */
export type Candidate = DocumentView & { requirementId?: string; outdated?: boolean; proposalId?: string | null };
export type WorkFile = { id: string; type: string | null; requirementId: string | null; title: string };

export interface PreparationContext {
  files: readonly Candidate[];
  drafts: readonly WorkFile[];
  noticeId: number;
  /** O dia da licitação, em que os documentos precisam valer; sem data, hoje. */
  deadline: string;
  today: string;
  catalog: Catalog;
  company: CompanyFacts;
}

/** Tem e está válido; alguém precisa olhar; falta. */
export type RowSignal = 'ok' | 'check' | 'missing';
/** `main` é a lista da aba; os outros são os grupos recolhidos. */
export type RowGroup = 'main' | 'company' | 'later' | 'excluded';
export type RowAction = 'view' | 'attach' | 'replace' | 'create' | 'continue' | 'sign' | 'choose' | 'add-type';

/** O que falta, o que conferir e o próximo passo de uma exigência. */
interface Assessment {
  missing: string[];
  checks: string[];
  action: RowAction | null;
  /** Falta um passo que não é conferir: assinar, terminar o rascunho ou dizer de quem é o documento. */
  blocked?: boolean;
  draft?: WorkFile;
}

export interface PreparationRow {
  item: ChecklistItem;
  page: DocumentGroup;
  group: RowGroup;
  signal: RowSignal;
  /** Por que falta ou o que conferir, em poucas palavras. */
  reasons: string[];
  action: RowAction | null;
  files: Candidate[];
  /** Os que podem ir com a habilitação: ficam de fora os vencidos e os da proposta, para o preço não ir junto. */
  deliverable: Candidate[];
  /** Os arquivos com a versão de cada um: a conferência vale só para eles. */
  versions: string[];
  draft?: WorkFile;
  suggestedType: SuggestedDocumentType | null;
  reviewable: boolean;
  reviewed: boolean;
}

const ATTESTATION_TYPE = 'ATESTADO_CAPACIDADE';

export function newRequirement(fields: Partial<RequirementFields> & Pick<RequirementFields, 'label'>): ChecklistItem {
  return {
    id: randomUUID(), type: null, reference: '', condition: '', notes: '', officialModel: '', maxAgeDays: null, scope: 'current',
    files: [], ...fields,
  };
}

export function pageOf(item: ChecklistItem, catalog: Catalog): DocumentGroup {
  const page = findDocumentType(catalog, item.type)?.page;
  return page && page !== 'orcamento' ? page : item.page ?? item.source?.suggestedType?.page ?? 'habilitacao';
}

export function hasEdited(item: ChecklistItem, field: keyof RequirementFields): boolean {
  return item.edits ? item.edits.includes(field) : !!item.edited;
}

/** O tipo criado depois da leitura, com o nome que ela sugeriu, passa a atender a exigência. */
export function adoptTypes(items: readonly ChecklistItem[], catalog: Catalog): void {
  const named = new Map(catalog.filter((type) => !type.archived && type.page !== 'orcamento')
    .map((type) => [lettersOf(type.name), type.id]));
  for (const item of items) {
    if (!item.type && !hasEdited(item, 'type')) item.type = named.get(lettersOf(item.source?.suggestedType?.name)) ?? null;
  }
}

const isCurrent = (file: Candidate) => file.current && !file.supersededAt;
const byRecency = (left: Candidate, right: Candidate) => right.issuedOn.localeCompare(left.issuedOn) || right.id - left.id;

/**
 * A via que substituiu esta. A troca de arquivo encerra a via antiga e grava a nova na mesma transação: o fim de uma e o
 * começo da outra são o mesmo instante.
 */
function replacementOf(file: Candidate, files: readonly Candidate[]): Candidate | undefined {
  return file.supersededAt ? files.find((next) => next.id > file.id && next.type === file.type
    && next.personId === file.personId && next.createdAt === file.supersededAt) : undefined;
}

function latestVersion(id: number, files: readonly Candidate[]): Candidate | undefined {
  let latest = files.find((file) => file.id === id);
  while (latest && !isCurrent(latest)) latest = replacementOf(latest, files);
  return latest;
}

/** A via nova de uma declaração criada para uma exigência continua sendo dela. */
export function followReplacements(files: readonly Candidate[]): Candidate[] {
  const followed = files.map((file) => ({ ...file }));
  for (const file of [...followed].sort((left, right) => left.id - right.id)) {
    const next = file.requirementId && replacementOf(file, followed);
    if (next) next.requirementId ??= file.requirementId;
  }
  return followed;
}

/** Os arquivos que a pessoa pode escolher para uma exigência: os vigentes, menos os da proposta e do orçamento. */
export function selectableFiles(files: readonly Candidate[], catalog: Catalog): Candidate[] {
  return files.filter((file) => {
    const page = findDocumentType(catalog, file.type)?.page;
    return isCurrent(file) && page !== 'proposta' && page !== 'orcamento';
  });
}

const shortDate = (date: string) => date.split('-').reverse().join('/');

/** Por que as datas do arquivo não servem no dia da licitação. */
function datesProblem(file: Candidate, item: ChecklistItem, { deadline, today }: PreparationContext): string | null {
  if (file.validUntil && file.validUntil < deadline) {
    return file.validUntil < today ? 'Venceu em ' + shortDate(file.validUntil)
      : 'Vence antes da licitação (' + shortDate(file.validUntil) + ')';
  }
  if (item.maxAgeDays !== null && addCalendarDays(file.issuedOn, item.maxAgeDays) < deadline) {
    return `Emissão de ${shortDate(file.issuedOn)} passa do limite de ${item.maxAgeDays} dias`;
  }
  return null;
}

/** Não serve pela data. Declaração não vence: a data registrada nela é a sugestão do sistema. */
function isExpired(file: Candidate, item: ChecklistItem, context: PreparationContext): boolean {
  return !isDeclaration(findDocumentType(context.catalog, file.type)) && !!datesProblem(file, item, context);
}

interface PickedFiles {
  files: Candidate[];
  /** O que ficou em dúvida na escolha. */
  notes: string[];
  /** Há documento de mais de uma pessoa: o sistema não escolhe. */
  undecided?: boolean;
  /** Criada no editor a partir desta exigência, com o modelo e a condição à vista. */
  own?: boolean;
  /** Foi a pessoa que escolheu. */
  chosen?: boolean;
}

/** Declaração: só as feitas para este edital. A de outra exigência serve quando o modelo é o mesmo, até alguém conferir. */
function pickDeclaration(item: ChecklistItem, items: readonly ChecklistItem[], context: PreparationContext): PickedFiles {
  const { files, catalog, noticeId } = context;
  const made = files.filter((file) => isCurrent(file) && file.originNoticeId === noticeId
    && isDeclaration(findDocumentType(catalog, file.type))).sort(byRecency);
  const own = made.find((file) => file.requirementId === item.id);
  if (own) return { files: [own], notes: [], own: true };

  const others = items.filter((row) => row.id !== item.id && !row.removed);
  const ownersOf = (file: Candidate) => others.filter((row) => file.requirementId === row.id
    || row.files.some((id) => latestVersion(id, files)?.id === file.id));
  const free = made.filter((file) => file.type === item.type && !ownersOf(file).length);
  if (free[0]) return { files: [free[0]], notes: free.length > 1 ? [`Há ${free.length} feitas para este edital: confirme qual vai`] : [] };

  const model = lettersOf(item.officialModel);
  for (const file of made) {
    const owner = ownersOf(file).find((row) => model ? lettersOf(row.officialModel) === model
      : item.type && row.type === item.type && !row.officialModel);
    if (owner) return { files: [file], notes: [`Feita para ${owner.reference ? 'o item ' + owner.reference : 'outra exigência'}: confira se serve`] };
  }
  // Com modelo próprio, ou quando o próprio edital pede uma declaração conjunta, ela não responde pelas outras.
  const jointAsked = items.some((row) => row.type === JOINT_DECLARATION_TYPE && !row.removed);
  const joint = model || jointAsked ? undefined : made.find((file) => file.type === JOINT_DECLARATION_TYPE);
  return joint ? { files: [joint], notes: ['Declaração conjunta: confira se inclui esta'] } : { files: [], notes: [] };
}

function pickByGroup(item: ChecklistItem, type: DocumentTypeDefinition, context: PreparationContext): PickedFiles {
  const same = context.files.filter((file) => isCurrent(file) && file.type === type.id).sort(byRecency);
  if (isAccountingDocument(type)) {
    const years = [...new Set(same.map((file) => file.accountingYear))].sort((left, right) => (right ?? 0) - (left ?? 0))
      .slice(0, item.fiscalYears ?? 1);
    return { files: years.flatMap((year) => same.filter((file) => file.accountingYear === year)), notes: [] };
  }
  const valid = same.filter((file) => !datesProblem(file, item, context));
  // Sem nenhum válido, fica o mais recente, para dizer o que há de errado com ele.
  const usable = valid.length ? valid : same.slice(0, 1);
  if (type.group === 'CERTIDOES') return { files: usable.slice(0, 1), notes: [] };
  if (isPersonalDocument(type) && new Set(usable.map((file) => file.personId)).size > 1) return { files: [], notes: [], undecided: true };
  return { files: usable, notes: usable.length > 1 ? [usable.length + ' arquivos: confirme quais vão'] : [] };
}

/** A escolha da pessoa, seguindo a via nova do arquivo trocado; sem ela, a automática. */
function pickFiles(item: ChecklistItem, items: readonly ChecklistItem[], context: PreparationContext): PickedFiles {
  const chosen = new Map(item.files.map((id) => latestVersion(id, context.files)).flatMap((file) => file ? [[file.id, file]] : []));
  const lost = chosen.size < item.files.length ? ['Um arquivo escolhido não vale mais'] : [];
  if (chosen.size) return { files: [...chosen.values()], notes: lost, chosen: true };
  const type = findDocumentType(context.catalog, item.type);
  const picked = pageOf(item, context.catalog) === 'declaracoes' ? pickDeclaration(item, items, context)
    : type ? pickByGroup(item, type, context) : { files: [], notes: [] };
  return { ...picked, notes: [...lost, ...picked.notes] };
}

function assessWithoutFiles(item: ChecklistItem, undecided: boolean, { catalog, drafts }: PreparationContext): Assessment {
  const type = findDocumentType(catalog, item.type);
  const draft = drafts.find((entry) => entry.requirementId === item.id)
    ?? drafts.find((entry) => isDeclaration(type) && entry.type === item.type && !entry.requirementId);
  if (draft) return { missing: [], checks: ['Rascunho no editor'], action: 'continue', blocked: true, draft };
  if (undecided) return { missing: [], checks: ['Escolha de quem é'], action: 'choose', blocked: true };
  if (isDeclaration(type)) return { missing: ['Não criada para este edital'], checks: [], action: 'create' };
  if (type) return { missing: ['Não anexado'], checks: [], action: 'attach' };
  // Sem tipo por escolha da pessoa, a exigência é só para conferir ("Visita feita").
  return item.source && !hasEdited(item, 'type') ? { missing: ['Não está na sua lista'], checks: [], action: 'add-type' }
    : { missing: [], checks: ['Sem documento ligado'], action: 'add-type' };
}

/** O que só uma pessoa sabe dizer sobre o conteúdo do documento: um motivo basta. */
function contentCheck(item: ChecklistItem, type: DocumentTypeDefinition | undefined, { chosen, own }: PickedFiles): string | null {
  if (own) return null;
  if (type?.id === ATTESTATION_TYPE) return 'Confira se o atestado atende';
  if (!chosen && isAccountingDocument(type)) return 'Confira se os exercícios são os pedidos';
  if (!chosen && isPersonalDocument(type)) return 'Confira se é a pessoa certa';
  if (item.officialModel) return 'Confira se segue o modelo (' + item.officialModel + ')';
  if (type?.group !== 'CERTIDOES' && (item.condition || item.source?.form)) return 'Confira a condição do edital';
  return item.source?.alternative ? 'O edital aceita outro documento no lugar' : null;
}

/** O limite que só vale sem validade impressa: a data igual à sugestão do sistema pode não estar no documento. */
function unprintedExpiryCheck(item: ChecklistItem, files: readonly Candidate[], deadline: string): string | null {
  const limit = item.source?.maxAgeDaysWithoutExpiry;
  if (!limit || hasEdited(item, 'maxAgeDays')) return null;
  const doubtful = files.some((file) => addCalendarDays(file.issuedOn, limit) < deadline
    && (!file.validUntil || file.validUntil === addCalendarDays(file.issuedOn, DEFAULT_DOCUMENT_VALIDITY_DAYS)));
  return doubtful ? `Sem validade impressa, vale só ${limit} dias` : null;
}

function assessFiles(item: ChecklistItem, picked: PickedFiles, context: PreparationContext): Assessment {
  const { files } = picked;
  const typeOf = (id: string | null) => findDocumentType(context.catalog, id);
  const type = typeOf(item.type);
  const missing: string[] = [];
  const checks = [...picked.notes];
  for (const file of files) {
    const problem = datesProblem(file, item, context);
    if (problem) (isExpired(file, item, context) ? missing : checks).push(files.length > 1 ? file.fileName + ': ' + problem : problem);
  }
  let action: RowAction = missing.length ? 'replace' : 'view';

  const years = new Set(files.map(({ accountingYear }) => accountingYear)).size;
  const needed = item.fiscalYears ?? 1;
  if (isAccountingDocument(type) && years < needed) {
    // Quem escolheu os arquivos pode ter os exercícios num só: confere, em vez de travar.
    (picked.chosen ? checks : missing).push(`Só ${years} de ${needed} exercícios`);
    if (!picked.chosen) action = 'attach';
  }
  const unsigned = !missing.length && files.some((file) => isDeclaration(typeOf(file.type)) && !file.signatureConfirmedAt);
  if (unsigned) {
    action = 'sign';
    checks.unshift('Assinatura pendente');
  }
  if (files.some(({ outdated }) => outdated)) checks.push('A proposta mudou depois deste documento');
  if (type && files.some((file) => file.type !== type.id) && picked.chosen) checks.push('Arquivo de outro tipo');
  if (pageOf(item, context.catalog) === 'declaracoes' && files.some(({ originNoticeId }) => originNoticeId !== context.noticeId)) {
    checks.push('Não foi feita para este edital');
  }
  for (const check of [contentCheck(item, type, picked), unprintedExpiryCheck(item, files, context.deadline)]) {
    if (check) checks.push(check);
  }
  return { missing, checks, action, blocked: unsigned };
}

/** O que a leitura do edital deixou em dúvida. */
function readingChecks(item: ChecklistItem, company: CompanyFacts): string[] {
  const checks = item.change === 'Alterada' ? ['Mudou na última leitura do edital'] : [];
  const { source } = item;
  if (!source) return checks;
  if (source.unconfirmed) checks.push('Não apareceu na última leitura do edital');
  if (!source.evidence.verified) checks.push('Trecho não localizado no edital');
  else if (source.evidence.clause && source.evidence.clauseVerified === false && !hasEdited(item, 'reference')) {
    checks.push('Confira o número do item');
  }
  if (source.onlyFor && !item.edits?.includes('scope') && fitsCompany(source.onlyFor, company) === 'unknown') {
    checks.push('Só para: ' + source.onlyFor);
  }
  return checks;
}

function isDeliverable(file: Candidate, item: ChecklistItem, context: PreparationContext): boolean {
  const page = findDocumentType(context.catalog, file.type)?.page;
  return page !== 'proposta' && page !== 'orcamento' && !isExpired(file, item, context);
}

function groupOf(item: ChecklistItem, company: CompanyFacts): RowGroup {
  if (item.removed || item.scope === 'excluded') return 'excluded';
  // Quem trouxe a exigência de volta para a lista já decidiu que ela vale.
  if (item.edits?.includes('scope')) return 'main';
  if (fitsCompany(item.source?.onlyFor, company) === 'no') return 'company';
  return item.scope === 'future' ? 'later' : 'main';
}

function evaluateItem(item: ChecklistItem, items: readonly ChecklistItem[], context: PreparationContext): PreparationRow {
  const portal = item.channel === 'portal';
  const picked: PickedFiles = portal ? { files: [], notes: [] } : pickFiles(item, items, context);
  const { missing, checks, action, blocked, draft }: Assessment = portal
    ? { missing: [], checks: ['Marque no portal da licitação'], action: null }
    : picked.files.length ? assessFiles(item, picked, context) : assessWithoutFiles(item, !!picked.undecided, context);
  checks.push(...readingChecks(item, context.company));

  const versions = picked.files.map((file) => file.id + ':' + file.version).sort();
  const reviewable = !missing.length && !blocked;
  const reviewed = reviewable && !!item.review && [...item.review.versions].sort().join() === versions.join();
  const signal: RowSignal = missing.length ? 'missing' : reviewed || !checks.length ? 'ok' : 'check';
  return {
    item, page: pageOf(item, context.catalog), group: groupOf(item, context.company), signal,
    reasons: signal === 'missing' ? missing : signal === 'check' ? checks : [],
    action, files: picked.files, deliverable: picked.files.filter((file) => isDeliverable(file, item, context)), versions, draft,
    reviewable, reviewed,
    suggestedType: item.type ? null : item.source?.suggestedType ?? null,
  };
}

/** O de/para inteiro, na ordem do edital. */
export function evaluatePreparation(items: readonly ChecklistItem[], context: PreparationContext): PreparationRow[] {
  return sortByNotice(items.map((item) => evaluateItem(item, items, context)));
}

export interface RowCounts { ok: number; check: number; missing: number; reviewed: number; total: number }

/** Conta só a lista da aba: os grupos recolhidos não pesam. */
export function countRows(rows: readonly PreparationRow[], page: DocumentGroup): RowCounts {
  const listed = rows.filter((row) => row.group === 'main' && row.page === page);
  const count = (signal: RowSignal) => listed.filter((row) => row.signal === signal).length;
  return {
    ok: count('ok'), check: count('check'), missing: count('missing'), total: listed.length,
    reviewed: listed.filter(({ reviewed }) => reviewed).length,
  };
}

/** O que vai junto com a proposta fica como lembrete; a própria proposta não precisa de um. */
export function proposalReminders(rows: readonly PreparationRow[]): PreparationRow[] {
  return rows.filter((row) => row.group === 'main' && row.page === 'proposta' && !/^proposta\b/i.test(row.item.label));
}
