import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { alias } from 'drizzle-orm/pg-core';
import { brasiliaDate } from '../collector/dates';
import type { TendersDb } from '../collector/database';
import {
  preparations as history,
  preparationDocuments as links,
  studioVersions as studio,
  tenderNotices as notices,
  tenderTrackings,
  tenderProposalDrafts as proposals,
  tenderProposalAnalyses as analyses,
  tenderPeople,
  tenderDocuments,
} from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { findDocumentType, isDeclarationType } from '../domains';
import { listDocuments, recordDeclarationSignature, type VaultActor } from './vaultDocuments';
import {
  evaluate,
  mergeAnalysis,
  newRequirement,
  progress,
  type Preparation,
  type Candidate,
  type WorkFile,
} from './preparationRules';
import { toBrasiliaIso } from './dates';

const tracking = alias(tenderTrackings, 'tracked');
const positive = z.number().int().positive().safe();
const edit = z
  .object({
    label: z.string().trim().min(1).max(280),
    type: z.string().max(30).nullable(),
    category: z.string().trim().min(1).max(100),
    notes: z.string().trim().max(2000),
    condition: z.string().max(450),
    phase: z.string().max(120),
    lot: z.string().max(100),
    due: z.union([z.literal(''), z.string().date()]),
    reference: z.string().max(280),
    signature: z.boolean(),
    anonymous: z.boolean(),
    officialModel: z.string().max(180),
    scope: z.enum(['current', 'future', 'excluded', 'evaluate']),
    maxAgeDays: positive.max(3650).nullable(),
    personId: positive.nullable().optional(),
    year: positive.min(1900).max(2199).nullable().optional(),
  })
  .strict();
const command = z
  .object({
    revision: z.number().int().nonnegative(),
    action: z.enum(['sync', 'add', 'edit', 'link', 'sign', 'review', 'reopen', 'validate', 'finish', 'package']),
    id: z.string().uuid().optional(),
    fields: edit.optional(),
    files: z.array(positive).max(300).optional(),
    versions: z.array(z.string().max(100)).max(300).optional(),
  })
  .strict();
export type PreparationCommand = z.infer<typeof command>;
const conflict = () =>
  new RequestInputError('A preparação ou os documentos mudaram. Atualize antes de continuar.', 409);
const scope = (accountId: number, noticeId: number) =>
  and(eq(history.accountId, accountId), eq(history.noticeId, noticeId));
// Um conjunto de consultas por página do quadro. O navegador recebe apenas os totais.
async function loadResources(db: TendersDb, actor: VaultActor, ids: number[]) {
  const { accountId } = actor;
  const documents = await listDocuments({ db, storage: null, now: () => new Date() }, actor);
  const writings = await db
    .select({
      noticeId: studio.noticeId,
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
        inArray(studio.noticeId, ids),
        eq(studio.kind, 'document'),
        eq(studio.current, true),
      ),
    )
    .orderBy(desc(studio.updatedAt));
  const prices = await db
    .select({ id: proposals.id, revision: proposals.revision })
    .from(proposals)
    .where(and(eq(proposals.accountId, accountId), inArray(proposals.noticeId, ids)));
  const issued = new Map(writings.filter((w) => w.documentId).map((w) => [w.documentId, w]));
  const files: Candidate[] = documents.items.map((f) => {
    const source = issued.get(f.id);
    return {
      ...f,
      requirementId: source?.requirementId ?? undefined,
      proposalId: source?.proposalId,
      outdated:
        !!source?.proposalId &&
        prices.find((p) => p.id === source.proposalId)?.revision !== Number(source.proposalRevision),
    };
  });
  return (noticeId: number) => {
    const drafts: WorkFile[] = writings
      .filter((w) => !w.final && w.noticeId === noticeId)
      .map(({ id, title, type, requirementId }) => ({ id, title, type, requirementId }));

    return { files: files.filter((f) => !f.originNoticeId || f.originNoticeId === noticeId), drafts };
  };
}
export async function preparationSummaries(db: TendersDb, actor: VaultActor, ids: number[]) {
  const tenant = actor.accountId;
  const saved = await db
    .selectDistinctOn([history.noticeId], {
      id: history.noticeId,
      state: history.state,
      hash: notices.payloadHash,
      deadline: notices.proposalClosesAt,
    })
    .from(history)
    .innerJoin(notices, eq(notices.id, history.noticeId))
    .where(and(eq(history.accountId, tenant), inArray(history.noticeId, ids)))
    .orderBy(history.noticeId, desc(history.revision));
  if (!saved.length) return [];
  const assets = await loadResources(db, actor, ids);
  const analysesById = await db
    .selectDistinctOn([analyses.noticeId], {
      id: analyses.noticeId,
      provider: analyses.provider,
      version: analyses.sourceVersion,
      error: analyses.error,
      execution: analyses.executionId,
    })
    .from(analyses)
    .where(and(eq(analyses.accountId, tenant), inArray(analyses.noticeId, ids)))
    .orderBy(analyses.noticeId, desc(analyses.updatedAt));
  return saved.map(({ id, state, hash, deadline }) => {
    const { files, drafts } = assets(id);
    const due = toBrasiliaIso(deadline)?.slice(0, 10) ?? brasiliaDate(new Date());
    const analysis = analysesById.find((a) => a.id === id);
    const changed =
      state.noticeVersion !== [hash, deadline].join('|') ||
      (!!analysis &&
        (analysis.error || analysis.execution
          ? !state.validated
          : state.analysis !== analysis.provider + ':' + analysis.version));
    const { total, done, canFinish } = progress(
      state.items.map((item) => evaluate(item, files, drafts, due)),
      !changed && !!(state.complete || state.validated),
    );
    return { id, total, done, ready: !!state.ready && canFinish };
  });
}
async function context(db: TendersDb, actor: VaultActor, noticeId: number, write: boolean) {
  const { accountId } = actor;
  const query = db
    .select({ hash: notices.payloadHash, deadline: notices.proposalClosesAt, status: tracking.status })
    .from(tracking)
    .innerJoin(notices, eq(notices.id, tracking.noticeId))
    .where(and(eq(tracking.accountId, accountId), eq(tracking.noticeId, noticeId)));
  const [notice] = await (write ? query.for('update', { of: tracking }) : query);
  const [saved] = await db
    .select({ revision: history.revision, state: history.state })
    .from(history)
    .where(scope(accountId, noticeId))
    .orderBy(desc(history.revision))
    .limit(1);
  if (!notice || (!saved && notice.status !== 'PARTICIPAR'))
    throw new RequestInputError('Marque o edital em Vou participar para iniciar a preparação.', 404);
  const noticeVersion = [notice.hash, notice.deadline].join('|');
  const state: Preparation = saved?.state ?? { items: [], sources: [], complete: false, noticeVersion };
  const [analysis] = await db
    .select({
      provider: analyses.provider,
      version: analyses.sourceVersion,
      noticeVersion: analyses.noticeVersion,
      result: analyses.result,
      error: analyses.error,
      execution: sql<boolean>`coalesce(${analyses.expiresAt} > now(),false)`,
    })
    .from(analyses)
    .where(and(eq(analyses.accountId, accountId), eq(analyses.noticeId, noticeId)))
    .orderBy(desc(analyses.updatedAt))
    .limit(1);
  const token = analysis?.provider + ':' + analysis?.version;
  const pending = !!(
    analysis?.result &&
    !analysis.error &&
    !analysis.execution &&
    analysis.noticeVersion === noticeVersion &&
    state.analysis !== token
  );
  const outdated =
    state.noticeVersion !== noticeVersion ||
    (!state.validated && !state.analysis && !!analysis?.result && analysis.noticeVersion !== noticeVersion);
  const deadline = toBrasiliaIso(notice.deadline)?.slice(0, 10) ?? brasiliaDate(new Date());
  const assets = await loadResources(db, actor, [noticeId]);
  const { files, drafts } = assets(noticeId);
  function summary() {
    const rows = state.items.map((item) => evaluate(item, files, drafts, deadline));
    const changed = outdated || (!!analysis?.error && !state.validated);
    const counts = progress(
      rows,
      !!(state.validated || state.complete) && !changed && !pending && !analysis?.execution,
    );
    return { rows, counts };
  }
  return {
    state,
    revision: saved?.revision ?? 0,
    noticeVersion,
    analysis,
    pending,
    token,
    outdated,
    deadline,
    files,
    drafts,
    summary,
  };
}

export async function readPreparation(db: TendersDb, actor: VaultActor, noticeId: number) {
  const data = await context(db, actor, noticeId, false);
  const { state, revision, pending, outdated, deadline, files } = data;
  const { rows, counts } = data.summary();
  return {
    revision,
    state,
    pending,
    outdated,
    deadline,
    files,
    counts,
    rows: rows.map(({ item, versions, draft, status, files }) => ({
      item,
      versions,
      draft,
      status,
      ids: files.map((f) => f.id),
    })),
  };
}
export type PreparationView = Awaited<ReturnType<typeof readPreparation>>;

export async function changePreparation(db: TendersDb, actor: VaultActor, noticeId: number, body: unknown) {
  const parsed = command.safeParse(body);
  if (!parsed.success) throw new RequestInputError('Confira os campos da preparação.');
  const input = parsed.data;
  const { accountId, userId } = actor;
  return db.transaction(async (tx) => {
    const data = await context(tx, actor, noticeId, true);
    const { state, analysis, noticeVersion } = data;
    if (input.revision !== data.revision) throw conflict();
    const { rows, counts } = data.summary();
    const row = rows.find((r) => r.item.id === input.id);
    delete state.package;
    if (input.action !== 'package' && input.action !== 'finish') state.ready = false;
    switch (input.action) {
      case 'sync': {
        if (!data.pending || !analysis?.result) return;
        mergeAnalysis(state, analysis.result);
        state.noticeVersion = noticeVersion;
        state.analysis = data.token;
        state.provider = analysis.provider;
        break;
      }
      case 'validate':
        if (data.pending || analysis?.execution) throw conflict();
        if (state.noticeVersion !== noticeVersion) for (const item of state.items) delete item.review;
        state.validated = true;
        state.noticeVersion = noticeVersion;
        break;
      case 'finish':
        if (!counts.canFinish)
          throw new RequestInputError('Resolva as pendências e confira as fontes antes de concluir.', 409);
        state.ready = true;
        break;
      case 'package': {
        const selected = new Set(input.files);
        const manifest = new Map<number, { id: number; name: string; version: string }>();
        for (const result of rows) {
          if (
            result.item.removed ||
            result.item.scope !== 'current' ||
            ['Revisão necessária', 'Fora do prazo de emissão', 'Proposta desatualizada', 'Vencido'].includes(
              result.status,
            )
          )
            continue;
          for (const file of result.files) {
            if (
              !selected.has(file.id) ||
              !file.current ||
              file.supersededAt ||
              file.outdated ||
              (file.validUntil && file.validUntil < (result.item.due || data.deadline))
            )
              continue;
            if (!manifest.has(file.id))
              manifest.set(file.id, {
                id: file.id,
                name: result.item.category + '/' + file.fileName,
                version: file.version,
              });
          }
        }
        if (!selected.size || selected.size !== manifest.size) throw conflict();
        state.package = [...manifest.values()];
        break;
      }
      case 'add':
      case 'edit': {
        const values = input.fields;
        if (!values || (values.type && !findDocumentType(values.type)))
          throw new RequestInputError('Confira o tipo documental.');
        if (values.personId) {
          const [person] = await tx
            .select({ id: tenderPeople.id })
            .from(tenderPeople)
            .where(and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.id, values.personId)));
          if (!person) throw new RequestInputError('Confira a pessoa selecionada.');
        }
        if (input.action === 'add') {
          if (state.items.length >= 600) throw new RequestInputError('Limite de exigências atingido.');
          state.items.push({ ...newRequirement(values.label, values.type), ...values, manual: true });
        } else {
          if (!row) throw conflict();
          if (row.item.type !== values.type) row.item.files = [];
          Object.assign(row.item, values, {
            edited: true,
            removed: false,
            change: undefined,
            review: undefined,
            signed: undefined,
          });
        }
        break;
      }
      default: {
        if (!row || row.item.removed) throw conflict();
        const item = row.item;
        if (input.action === 'reopen') {
          delete item.review;
          delete item.signed;
          break;
        }
        if (input.action === 'link') {
          if (!input.files) throw conflict();
          const ids = [...new Set(input.files)];
          if (
            !ids.every((id) =>
              data.files.some(
                (f) =>
                  f.id === id &&
                  (!item.type || f.type === item.type) &&
                  (!item.personId || f.personId === item.personId),
              ),
            )
          )
            throw conflict();
          item.files = ids;
          item.detached = !ids.length;
          delete item.review;
          delete item.signed;
          break;
        }
        if (
          (!row.files.length && (item.type || item.signature || !item.notes)) ||
          item.scope !== 'current' ||
          JSON.stringify(input.versions) !== JSON.stringify(row.versions)
        )
          throw conflict();
        item.files = row.files.map((f) => f.id);
        if (input.action === 'sign') {
          if (row.status !== 'Assinatura pendente') throw conflict();
          item.signed = row.versions;
        } else {
          if (!['Disponível', 'Necessita conferência'].includes(row.status)) throw conflict();
          item.review = { by: userId, at: new Date().toISOString(), versions: row.versions };
        }
      }
    }
    const revision = data.revision + 1;
    const refs = state.items.flatMap((item) =>
      item.files.map((documentId) => ({ accountId, noticeId, revision, requirementId: item.id, documentId })),
    );
    if (state.package)
      for (const file of state.package) {
        const owner = rows.find((r) => r.files.some((f) => f.id === file.id));
        if (owner && !refs.some((r) => r.documentId === file.id))
          refs.push({ accountId, noticeId, revision, requirementId: owner.item.id, documentId: file.id });
      }
    if (refs.length > 5000) throw new RequestInputError('Excesso de vínculos.');
    if (refs.length) {
      const ids = [...new Set(refs.map((r) => r.documentId))];
      const locked = await tx
        .select({ id: tenderDocuments.id, version: tenderDocuments.updatedAt })
        .from(tenderDocuments)
        .where(and(eq(tenderDocuments.accountId, accountId), inArray(tenderDocuments.id, ids)))
        .orderBy(tenderDocuments.id)
        .for(input.action === 'sign' ? 'update' : 'share');
      if (
        locked.length !== ids.length ||
        locked.some((f) => data.files.find((d) => d.id === f.id)?.version !== f.version)
      )
        throw conflict();
    }
    if (input.action === 'sign' && row) {
      for (const file of row.files) {
        if (isDeclarationType(file.type) && !file.signatureConfirmedAt) {
          await recordDeclarationSignature({ db: tx, storage: null, now: () => new Date() }, actor, file.id, true);
        }
      }
    }
    const [saved] = await tx
      .insert(history)
      .values({ accountId, noticeId, userId, revision, state })
      .onConflictDoNothing()
      .returning({ revision: history.revision });
    if (!saved) throw conflict();
    if (refs.length) await tx.insert(links).values(refs);
    return revision;
  });
}
