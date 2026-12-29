import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { findDocumentType, type DocumentTypeDefinition } from '../domains';
import { lettersOf } from './noticeExcerpts';
import { hasEdited, type ChecklistItem, type Preparation, type RequirementFields } from './preparationRules';
import type { AnalyzedRequirement, ProposalAnalysisResult, ProposalEvidence, ProposalSource } from './proposalAnalysisTypes';

// Releitura do edital: liga o que a IA leu agora às linhas que já existiam, sem perder o que a pessoa fez nelas. A posição na
// lista não serve de identidade: uma errata reordena os itens.

type Catalog = readonly DocumentTypeDefinition[];

/** O começo do trecho que basta para saber onde dois textos se encontram. */
const ALIGNMENT_LETTERS = 40;

/** O número do item sem depender de espaço, parêntese e ponto final ("9.1.1 a)" é "9.1.1a"). */
const clauseKey = (clause: string | null | undefined) =>
  (clause ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}.]/gu, '').replace(/\.+$/, '');

/**
 * O mesmo texto do edital, ainda que a cópia comece um pouco antes ou depois. Um texto cortado ("…", ou de leitura antiga)
 * só precisa coincidir até onde vai.
 */
export function sameText(left: string, right: string, partial = false): boolean {
  const [a, b] = [lettersOf(left), lettersOf(right)];
  const [ahead, behind] = [a.indexOf(b.slice(0, ALIGNMENT_LETTERS)), b.indexOf(a.slice(0, ALIGNMENT_LETTERS))];
  if (ahead < 0 && behind < 0) return false;
  const [first, second] = ahead >= 0 ? [a.slice(ahead), b] : [a, b.slice(behind)];
  const shared = Math.min(first.length, second.length);
  return first.slice(0, shared) === second.slice(0, shared)
    && (first.length === second.length || partial || left.endsWith('…') || right.endsWith('…'));
}

/** O mesmo lugar do edital. O trecho segue pelos itens seguintes: se um começa bem depois do outro, já é outro item. */
function samePlace(left: string, right: string): boolean {
  const near = (text: string, start: string) => {
    const at = text.indexOf(start.slice(0, ALIGNMENT_LETTERS));
    return at >= 0 && at <= ALIGNMENT_LETTERS;
  };
  const [a, b] = [lettersOf(left), lettersOf(right)];
  return (near(a, b) || near(b, a)) && sameText(left, right, true);
}

/** O mesmo documento: pelo tipo da conta ou, sem ele, pelo nome. */
function sameDocument(item: ChecklistItem, row: AnalyzedRequirement, catalog: Catalog): boolean {
  const known = [item.type, item.source?.type].filter((type) => !!type);
  if (row.type && known.length) return known.includes(row.type);
  const nameOf = (type: string | null | undefined) => findDocumentType(catalog, type)?.name;
  const names = [item.label, item.source?.label, item.source?.suggestedType?.name, ...known.map(nameOf)].map(lettersOf);
  return [row.label, row.suggestedType?.name, nameOf(row.type)].map(lettersOf).some((name) => name && names.includes(name));
}

/** Quanto a linha antiga se parece com a nova, para desempatar as que têm o mesmo número e o mesmo documento. */
function likeness({ source }: ChecklistItem, row: AnalyzedRequirement): number {
  const same = (field: 'officialModel' | 'onlyFor' | 'annex' | 'label') => Number(lettersOf(source?.[field]) === lettersOf(row[field]));
  return same('officialModel') * 4 + same('onlyFor') * 4 + same('annex') * 2 + same('label')
    + Number(!!source && samePlace(source.evidence.excerpt, row.evidence.excerpt));
}

/** Liga cada exigência lida à linha que já existia, da pista mais forte para a mais fraca. */
export function matchRequirements(items: readonly ChecklistItem[], rows: readonly AnalyzedRequirement[], catalog: Catalog) {
  const matched = new Map<AnalyzedRequirement, ChecklistItem>();
  const remaining = new Set(items.filter((item) => item.source));
  const link = (row: AnalyzedRequirement, item: ChecklistItem | undefined) => {
    if (!item) return;
    matched.set(row, item);
    remaining.delete(item);
  };
  const unread = () => rows.filter((row) => !matched.has(row));
  const sameClause = ({ source }: ChecklistItem, { evidence }: AnalyzedRequirement) =>
    !!evidence.clause && clauseKey(source?.evidence.clause) === clauseKey(evidence.clause);
  const sameExcerpt = ({ source }: ChecklistItem, { evidence }: AnalyzedRequirement) =>
    !!source && samePlace(source.evidence.excerpt, evidence.excerpt);
  const sameModel = ({ source }: ChecklistItem, { officialModel }: AnalyzedRequirement) =>
    !!lettersOf(officialModel) && lettersOf(source?.officialModel) === lettersOf(officialModel);
  /** Dois tipos diferentes são dois documentos, ainda que no mesmo item: ligar um ao outro esconderia uma exigência. */
  const compatible = ({ source }: ChecklistItem, { type }: AnalyzedRequirement) => !type || !source?.type || source.type === type;
  /** Só quando não há outra possibilidade dos dois lados. */
  const linkUnique = (alike: (item: ChecklistItem, row: AnalyzedRequirement) => boolean) => {
    const near = unread().map((row) => ({ row, items: [...remaining].filter((item) => alike(item, row)) }));
    const claims = near.flatMap(({ items: found }) => found);
    for (const { row, items: found } of near) {
      if (found.length === 1 && claims.filter((item) => item === found[0]).length === 1) link(row, found[0]);
    }
  };

  for (const row of rows) link(row, [...remaining].find((item) => isDeepStrictEqual(item.source, row)));
  // Mesmo número e mesmo documento: primeiro os pares mais parecidos, para um não tomar o lugar do outro.
  const pairs = unread().flatMap((row) => [...remaining].filter((item) => sameClause(item, row) && sameDocument(item, row, catalog))
    .map((item) => ({ row, item, score: likeness(item, row) }))).sort((left, right) => right.score - left.score);
  for (const { row, item } of pairs) if (!matched.has(row) && remaining.has(item)) link(row, item);
  // Renumerado na retificação, com o mesmo texto.
  linkUnique((item, row) => sameDocument(item, row, catalog) && sameExcerpt(item, row));
  // A IA deu outro nome ao mesmo item, ou só agora reconheceu o tipo dele.
  linkUnique((item, row) => compatible(item, row) && sameClause(item, row) && sameModel(item, row));
  linkUnique((item, row) => compatible(item, row) && sameClause(item, row) && sameExcerpt(item, row));
  linkUnique((item, row) => compatible(item, row) && sameExcerpt(item, row));
  linkUnique((item, row) => sameDocument(item, row, catalog));
  return { matched, remaining: [...remaining] };
}

/** Preparações da leitura antiga listavam também multas, fiscalização e garantias. */
const isOldReading = ({ channel }: AnalyzedRequirement) => channel === undefined;

/**
 * As exigências de antes que a leitura nova não trouxe, mas que continuam no edital: a IA pode ter deixado passar. O trecho é
 * procurado no texto novo; no arquivo só de imagem, basta o arquivo ser o mesmo.
 */
export function stillRequired(
  state: Preparation, { requirements, sources }: Pick<ProposalAnalysisResult, 'requirements' | 'sources'>,
  locate: (evidence: ProposalEvidence) => ProposalEvidence, catalog: Catalog,
): AnalyzedRequirement[] {
  const { remaining } = matchRequirements(state.items.filter((item) => !item.removed), requirements, catalog);
  return remaining.flatMap(({ source: row }) => {
    if (!row || isOldReading(row)) return [];
    const hash = state.sources.find(({ id }) => id === row.evidence.source)?.contentHash;
    const file = hash ? sources.find(({ contentHash }) => contentHash === hash) : undefined;
    const evidence = locate({ ...row.evidence, source: file?.id ?? row.evidence.source });
    return evidence.verified || file?.status === 'visual' ? [{ ...row, unconfirmed: true, evidence }] : [];
  });
}

const FIELDS: readonly (keyof RequirementFields)[] = [
  'label', 'type', 'page', 'reference', 'condition', 'notes', 'officialModel', 'maxAgeDays', 'fiscalYears', 'channel', 'scope',
];

function readFields(row: AnalyzedRequirement): RequirementFields {
  return {
    label: row.label, type: row.type, page: undefined, reference: row.evidence.clause ?? '', condition: row.condition ?? '', notes: '',
    officialModel: row.officialModel ?? '', maxAgeDays: row.maxAgeDays, fiscalYears: row.fiscalYears ?? null, channel: row.channel ?? 'file',
    scope: /contratação|vencedor|execução contratual|adjudicação/i.test(row.phase ?? '') ? 'future' : 'current',
  };
}

/** O que o edital pede mudou: o texto, o prazo, o modelo ou os exercícios. Outra redação da IA não conta. */
function requirementChanged(before: AnalyzedRequirement, after: AnalyzedRequirement, sameFile: boolean): boolean {
  const limits = ({ maxAgeDays, maxAgeDaysWithoutExpiry, fiscalYears, officialModel }: AnalyzedRequirement) =>
    [maxAgeDays ?? null, maxAgeDaysWithoutExpiry ?? null, fiscalYears ?? null, lettersOf(officialModel)];
  return !isDeepStrictEqual(limits(before), limits(after))
    || (!sameFile && !sameText(before.evidence.excerpt, after.evidence.excerpt, isOldReading(before)));
}

/** Atualiza a lista com uma leitura do edital. O que a pessoa mudou, anotou, escolheu ou conferiu é mantido. */
export function mergeAnalysis(state: Preparation, result: ProposalAnalysisResult, catalog: Catalog): void {
  const hashOf = (sources: readonly ProposalSource[], id: number) => sources.find((source) => source.id === id)?.contentHash;
  const knownFiles = new Set(state.sources.map(({ contentHash }) => contentHash));
  const rectified = !!state.analysis && result.sources.some(({ contentHash }) => contentHash && !knownFiles.has(contentHash));
  const { matched, remaining } = matchRequirements(state.items, result.requirements, catalog);
  const items = state.items.filter((item) => !item.source);

  for (const row of result.requirements) {
    const fields = readFields(row);
    const item = matched.get(row);
    if (!item?.source) {
      items.push({ id: randomUUID(), files: [], ...fields, source: row, ...(rectified ? { change: 'Nova' as const } : {}) });
      continue;
    }
    const kept = Object.fromEntries(FIELDS.filter((field) => field === 'notes' || hasEdited(item, field)).map((field) => [field, item[field]]));
    const before = hashOf(state.sources, item.source.evidence.source);
    const changed = !row.unconfirmed && requirementChanged(item.source, row, !!before && before === hashOf(result.sources, row.evidence.source));
    const { review, removed, change, ...rest } = item;
    items.push({
      ...rest, ...fields, ...kept, source: row,
      ...(changed ? { change: 'Alterada' as const } : { change: removed ? 'Nova' as const : change, review }),
    });
  }
  for (const item of remaining) {
    const touched = !!item.edits?.length || !!item.edited || !!item.notes || item.files.length > 0;
    // A leitura antiga trazia o que não é documento: sem nada da pessoa, a linha só sai.
    if (!item.source || (!touched && (item.removed || isOldReading(item.source)))) continue;
    // Numa leitura completa o texto saiu mesmo do edital, e a conferência antiga não vale mais.
    const review = result.complete ? undefined : item.review;
    if (touched || !result.complete) items.push({ ...item, review, source: { ...item.source, unconfirmed: true } });
    else items.push({ ...item, review, change: 'Removida', removed: true });
  }
  state.items = items;
  state.sources = result.sources;
  state.notices = result.notices ?? [];
  state.complete = result.complete;
  state.validated = false;
}
