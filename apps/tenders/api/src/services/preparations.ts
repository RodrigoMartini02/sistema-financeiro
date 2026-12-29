import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { brasiliaDate } from '../collector/dates';
import type { TendersDb } from '../collector/database';
import { accounts, users } from '../db/identity';
import {
  preparations as history,
  preparationDocuments as links,
  studioVersions as studio,
  tenderNotices as notices,
  tenderTrackings,
  tenderProposalDrafts as proposals,
  tenderProposalAnalyses as analyses,
  tenderDocuments,
} from '../db/schema';
import { DOCUMENT_TYPE_CODE, documentGroups, findDocumentType, isDeclaration, type DocumentTypeDefinition } from '../domains';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { listDocumentTypes } from './documentTypes';
import { mergeAnalysis } from './preparationMerge';
import {
  adoptTypes,
  countRows,
  evaluatePreparation,
  followReplacements,
  newRequirement,
  proposalReminders,
  selectableFiles,
  type Candidate,
  type ChecklistItem,
  type Preparation,
  type PreparationRow,
  type RequirementFields,
  type WorkFile,
} from './preparationRules';
import { listDocuments, recordDeclarationSignature, type VaultActor } from './vaultDocuments';

// O de/para gravado por conta e edital. As regras ficam em preparationRules; aqui, o banco: junta a lista, os arquivos da
// empresa e a leitura da IA, e grava uma revisão a cada mudança.

const MAX_ITEMS = 600;
const MAX_LINKS = 5000;
const positive = z.number().int().positive().safe();
const requirementFields = z
  .object({
    label: z.string().trim().min(1).max(280),
    type: z.string().regex(DOCUMENT_TYPE_CODE).nullable(),
    page: z.enum(documentGroups),
    reference: z.string().trim().max(280),
    condition: z.string().trim().max(450),
    notes: z.string().trim().max(2000),
    officialModel: z.string().trim().max(180),
    maxAgeDays: positive.max(3650).nullable(),
    fiscalYears: positive.max(10).nullable(),
    channel: z.enum(['file', 'portal']),
    scope: z.enum(['current', 'excluded']),
  })
  .strict()
  .partial();
const list = { revision: z.number().int().nonnegative() };
const row = { ...list, id: z.string().uuid() };
/** Os arquivos que a pessoa tinha na tela: se mudaram depois, o pedido não vale. */
const seen = { ...row, versions: z.array(z.string().max(100)).max(300) };
const command = z.discriminatedUnion('action', [
  z.object({ ...list, action: z.literal('sync') }).strict(),
  z.object({ ...list, action: z.literal('validate') }).strict(),
  z.object({ ...list, action: z.literal('add'), fields: requirementFields.required({ label: true }) }).strict(),
  z.object({ ...row, action: z.literal('edit'), fields: requirementFields }).strict(),
  z.object({ ...row, action: z.literal('link'), files: z.array(positive).max(300) }).strict(),
  z.object({ ...row, action: z.literal('reopen') }).strict(),
  z.object({ ...seen, action: z.literal('sign') }).strict(),
  z.object({ ...seen, action: z.literal('review') }).strict(),
]);
export type PreparationCommand = z.infer<typeof command>;
type ItemCommand = Extract<PreparationCommand, { id: string }>;

const conflict = () =>
  new RequestInputError('A lista ou os documentos mudaram. Atualize antes de continuar.', 409);
const tracking = alias(tenderTrackings, 'tracked');

/** Os arquivos que podem atender o edital e os rascunhos dele no editor. */
async function loadFiles(db: TendersDb, actor: VaultActor, noticeId: number) {
  const { accountId } = actor;
  const documents = await listDocuments({ db, storage: null, now: () => new Date() }, actor, [noticeId]);
  const writings = await db
    .select({
      id: studio.id,
      documentId: studio.documentId,
      title: studio.title,
      final: studio.pdfId,
      type: sql<string | null>`${studio.payload}->>'documentType'`,
      requirementId: sql<string | null>`${studio.payload}->>'requirementId'`,
      proposalId: sql<string | null>`${studio.payload}->>'proposalId'`,
      proposalRevision: sql<string | null>`${studio.payload}->>'proposalRevision'`,
    })
    .from(studio)
    .where(
      and(
        eq(studio.accountId, accountId),
        eq(studio.noticeId, noticeId),
        eq(studio.kind, 'document'),
        eq(studio.current, true),
      ),
    )
    .orderBy(desc(studio.updatedAt));
  const prices = await db
    .select({ id: proposals.id, revision: proposals.revision })
    .from(proposals)
    .where(and(eq(proposals.accountId, accountId), eq(proposals.noticeId, noticeId)));
  const issued = new Map(writings.filter((w) => w.documentId).map((w) => [w.documentId, w]));
  const files = documents.items.map((file): Candidate => {
    const source = issued.get(file.id);
    return {
      ...file,
      requirementId: source?.requirementId ?? undefined,
      proposalId: source?.proposalId,
      outdated:
        !!source?.proposalId &&
        prices.find((p) => p.id === source.proposalId)?.revision !== Number(source.proposalRevision),
    };
  });
  const drafts = writings
    .filter((w) => !w.final)
    .map(({ id, title, type, requirementId }): WorkFile => ({ id, title, type, requirementId }));
  return { files: followReplacements(files), drafts };
}

/** O de/para do edital com tudo que as regras usam. */
export async function loadPreparation(db: TendersDb, actor: VaultActor, noticeId: number, write: boolean) {
  const { accountId } = actor;
  const query = db
    .select({
      hash: notices.payloadHash,
      deadline: notices.proposalClosesAt,
      number: sql<string | null>`coalesce(${notices.purchaseNumber}, ${notices.processNumber})`,
      status: tracking.status,
    })
    .from(tracking)
    .innerJoin(notices, eq(notices.id, tracking.noticeId))
    .where(and(eq(tracking.accountId, accountId), eq(tracking.noticeId, noticeId)));
  const [notice] = await (write ? query.for('update', { of: tracking }) : query);
  const [saved] = await db
    .select({ revision: history.revision, state: history.state })
    .from(history)
    .where(and(eq(history.accountId, accountId), eq(history.noticeId, noticeId)))
    .orderBy(desc(history.revision))
    .limit(1);
  if (!notice || (!saved && notice.status !== 'PARTICIPAR'))
    throw new RequestInputError('Marque o edital em Vou participar para conferir as exigências.', 404);
  const noticeVersion = [notice.hash, notice.deadline].join('|');
  const state: Preparation = saved?.state ?? { items: [], sources: [], complete: false, noticeVersion };
  const [analysis] = await db
    .select({
      provider: analyses.provider,
      version: analyses.sourceVersion,
      noticeVersion: analyses.noticeVersion,
      running: sql<boolean>`coalesce(${analyses.expiresAt} > now(), false)`,
      finished: sql<boolean>`${analyses.error} is null and ${analyses.executionId} is null`,
      result: analyses.result,
    })
    .from(analyses)
    .where(and(eq(analyses.accountId, accountId), eq(analyses.noticeId, noticeId)))
    .orderBy(desc(analyses.updatedAt))
    .limit(1);
  const token = analysis && analysis.provider + ':' + analysis.version;
  const { files, drafts } = await loadFiles(db, actor, noticeId);
  const catalog = await listDocumentTypes(db, accountId);
  const [company] = await db
    .select({
      size: accounts.size,
      legalType: accounts.legalType,
      legalNature: accounts.legalNature,
      document: accounts.document,
    })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  if (!company) throw new RequestInputError('Empresa não encontrada.', 404);
  const today = brasiliaDate(new Date());
  const deadline = toBrasiliaIso(notice.deadline)?.slice(0, 10) ?? today;
  adoptTypes(state.items, catalog);
  return {
    state,
    number: notice.number,
    revision: saved?.revision ?? 0,
    noticeVersion,
    analysis,
    token,
    /** Há uma leitura nova, deste mesmo edital, que ainda não entrou na lista. */
    pending: !!analysis?.result && analysis.finished && analysis.noticeVersion === noticeVersion && state.analysis !== token,
    /** O edital mudou depois da última leitura ou conferência. */
    outdated: state.noticeVersion !== noticeVersion,
    deadline,
    files,
    catalog,
    rows: evaluatePreparation(state.items, { files, drafts, noticeId, deadline, today, catalog, company }),
  };
}
type LoadedPreparation = Awaited<ReturnType<typeof loadPreparation>>;

async function reviewerNames(db: TendersDb, rows: readonly PreparationRow[]): Promise<Map<number, string>> {
  const ids = [...new Set(rows.flatMap(({ item, reviewed }) => (reviewed && item.review ? [item.review.by] : [])))];
  if (!ids.length) return new Map();
  const people = await db
    .select({ id: users.id, name: users.name, lastName: users.lastName })
    .from(users)
    .where(inArray(users.id, ids));
  return new Map(people.map(({ id, name, lastName }) => [id, [name, lastName].filter(Boolean).join(' ')]));
}

export async function readPreparation(db: TendersDb, actor: VaultActor, noticeId: number, storageAvailable = false) {
  const { state, rows, files, catalog, ...data } = await loadPreparation(db, actor, noticeId, false);
  const names = await reviewerNames(db, rows);
  const offered = new Set([...selectableFiles(files, catalog), ...rows.flatMap((entry) => entry.files)].map(({ id }) => id));
  return {
    revision: data.revision,
    pending: data.pending,
    outdated: data.outdated,
    analysed: !!state.analysis,
    /** Parte do edital não pôde ser lida, e ninguém disse que já conferiu. */
    partial: !!state.analysis && !state.complete && !state.validated,
    storageAvailable,
    deadline: data.deadline,
    sources: state.sources,
    notices: state.notices ?? [],
    reminders: proposalReminders(rows).map(({ item }) => item.id),
    counts: { habilitacao: countRows(rows, 'habilitacao'), declaracoes: countRows(rows, 'declaracoes') },
    files: files.filter(({ id }) => offered.has(id)),
    rows: rows.map(({ item, files: used, deliverable, reviewed, ...entry }) => ({
      ...entry,
      item,
      ids: used.map(({ id }) => id),
      deliverable: deliverable.map(({ id }) => id),
      reviewed: reviewed && item.review ? { name: names.get(item.review.by) ?? '', at: item.review.at } : null,
    })),
  };
}
export type PreparationView = Awaited<ReturnType<typeof readPreparation>>;

/** Só tipos ativos da conta, ou o que a exigência já tinha; o orçamento não é exigência de edital. */
function assertType(type: string | null | undefined, catalog: readonly DocumentTypeDefinition[], current?: string | null) {
  if (!type || type === current) return;
  const chosen = findDocumentType(catalog, type);
  if (!chosen || chosen.archived || chosen.page === 'orcamento')
    throw new RequestInputError('Escolha um tipo de documento ativo da empresa.');
}

const REQUIREMENT_FIELDS = Object.keys(requirementFields.shape) as (keyof RequirementFields)[];
/** Mudar só o texto não muda que arquivo atende: a conferência continua valendo. */
const TEXT_FIELDS: readonly (keyof RequirementFields)[] = ['label', 'reference', 'condition', 'notes'];

/** Grava o que a pessoa mudou e marca os campos, para a releitura do edital não mexer neles. */
function editItem(item: ChecklistItem, fields: Partial<RequirementFields>): void {
  const sent = REQUIREMENT_FIELDS.filter((field) => fields[field] !== undefined);
  const changed = sent.filter((field) => (item[field] ?? null) !== fields[field]);
  if (changed.includes('type')) item.files = [];
  if (changed.some((field) => !TEXT_FIELDS.includes(field))) delete item.review;
  item.edits = [...new Set([...(item.edits ?? (item.edited ? REQUIREMENT_FIELDS : [])), ...sent])];
  Object.assign(item, fields);
  if (fields.scope === 'current' && item.removed) {
    delete item.removed;
    delete item.change;
  }
}

/** Muda uma exigência. A assinatura não fica na lista: é gravada no próprio documento. */
function changeItem({ rows, files, catalog }: LoadedPreparation, input: ItemCommand, userId: number): void {
  const current = rows.find(({ item }) => item.id === input.id);
  if (!current || (current.item.removed && input.action !== 'edit')) throw conflict();
  const { item } = current;
  if ('versions' in input && [...input.versions].sort().join() !== current.versions.join()) throw conflict();
  switch (input.action) {
    case 'edit':
      assertType(input.fields.type, catalog, item.type);
      editItem(item, input.fields);
      break;
    case 'link': {
      const offered = new Set(selectableFiles(files, catalog).map(({ id }) => id));
      if (item.channel === 'portal' || !input.files.every((id) => offered.has(id))) throw conflict();
      item.files = [...new Set(input.files)];
      delete item.review;
      break;
    }
    case 'reopen':
      delete item.review;
      break;
    case 'sign':
      if (current.action !== 'sign') throw conflict();
      break;
    case 'review':
      if (!current.reviewable) throw new RequestInputError('Resolva o que falta antes de marcar como conferido.', 409);
      item.review = { by: userId, at: new Date().toISOString(), versions: current.versions };
      delete item.change;
  }
}

/** Muda a lista conforme o pedido. */
function applyCommand(data: LoadedPreparation, input: PreparationCommand, userId: number): void {
  const { state, catalog, analysis } = data;
  switch (input.action) {
    case 'sync':
      if (!analysis?.result) throw conflict();
      mergeAnalysis(state, analysis.result, catalog);
      state.noticeVersion = data.noticeVersion;
      state.analysis = data.token;
      state.provider = analysis.provider;
      break;
    case 'validate':
      if (data.pending || analysis?.running) throw conflict();
      state.validated = true;
      state.noticeVersion = data.noticeVersion;
      break;
    case 'add':
      if (state.items.length >= MAX_ITEMS) throw new RequestInputError('Limite de exigências atingido.');
      assertType(input.fields.type, catalog);
      state.items.push({ ...newRequirement(input.fields), manual: true });
      break;
    default:
      changeItem(data, input, userId);
  }
}

/** Os arquivos escolhidos e os conferidos: gravados com a revisão, não podem ser apagados. */
function linkedFiles({ files, review }: ChecklistItem): number[] {
  return [...new Set([...files, ...(review?.versions ?? []).map((version) => Number.parseInt(version, 10))])];
}

export async function changePreparation(db: TendersDb, actor: VaultActor, noticeId: number, body: unknown): Promise<void> {
  const parsed = command.safeParse(body);
  if (!parsed.success) throw new RequestInputError('Confira os campos da exigência.');
  const input = parsed.data;
  const { accountId, userId } = actor;
  await db.transaction(async (tx) => {
    const data = await loadPreparation(tx, actor, noticeId, true);
    // Duas telas abertas recebem a mesma leitura: a segunda não tem mais o que fazer.
    if (input.action === 'sync' && !data.pending) return;
    if (input.revision !== data.revision) throw conflict();
    applyCommand(data, input, userId);

    const { state } = data;
    const revision = data.revision + 1;
    const refs = state.items.flatMap((item) =>
      linkedFiles(item).map((documentId) => ({ accountId, noticeId, revision, requirementId: item.id, documentId })));
    if (refs.length > MAX_LINKS) throw new RequestInputError('Excesso de vínculos.');
    const signing = input.action === 'sign' ? data.rows.find((entry) => entry.item.id === input.id)?.files ?? [] : [];
    const ids = [...new Set([...refs.map(({ documentId }) => documentId), ...signing.map(({ id }) => id)])];
    if (ids.length) {
      const locked = await tx
        .select({ id: tenderDocuments.id, version: tenderDocuments.updatedAt })
        .from(tenderDocuments)
        .where(and(eq(tenderDocuments.accountId, accountId), inArray(tenderDocuments.id, ids)))
        .orderBy(tenderDocuments.id)
        .for(signing.length ? 'update' : 'share');
      const versions = new Map(data.files.map(({ id, version }) => [id, version]));
      if (locked.length !== ids.length || locked.some(({ id, version }) => versions.get(id) !== version)) throw conflict();
    }
    for (const file of signing) {
      if (file.signatureConfirmedAt || !isDeclaration(findDocumentType(data.catalog, file.type))) continue;
      await recordDeclarationSignature({ db: tx, storage: null, now: () => new Date() }, actor, file.id, true);
    }
    const [saved] = await tx
      .insert(history)
      .values({ accountId, noticeId, userId, revision, state })
      .onConflictDoNothing()
      .returning({ revision: history.revision });
    if (!saved) throw conflict();
    if (refs.length) await tx.insert(links).values(refs);
  });
}
