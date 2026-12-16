import { randomUUID } from 'node:crypto';
import { and, arrayOverlaps, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { TendersDb } from '../collector/database';
import { tenderDocuments as documents, tenderNotices as notices, tenderProposalDocuments as selections,
  tenderPeople as people, tenderProposalDrafts as drafts, tenderProposalItems as items, tenderTrackings as trackings } from '../db/schema';
import { findDocumentType } from '../domains';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { MAX_PROPOSAL_ITEMS, priceProposalLine, type ProposalLine } from './proposalPricing';
import { readDocumentDate } from './vaultInput';

const draftFields = { id: drafts.id, title: drafts.title, revision: drafts.revision, updatedAt: drafts.updatedAt, noticeId: drafts.noticeId };
const adaptedDraft = alias(drafts, 'adaptation');
const itemFields = {
  number: items.number, description: items.description, unit: items.unit, quantity: items.quantity,
  unitPrice: items.unitPrice, discount: items.discount, total: items.total, basis: items.basis,
};
const decimal = (integerDigits: number, scale: number) =>
  z.string().regex(new RegExp('^\\d{1,' + integerDigits + '}(?:\\.\\d{1,' + scale + '})?$')).nullable();

const draftInput = z.object({
  title: z.string().trim().min(1).max(120),
  revision: z.number().int().min(0).max(2_147_483_646),
  noticeId: z.number().int().positive().safe().nullable().optional(),
  referenceDate: z.string().max(10).nullable().optional(),
  representativeId: z.number().int().positive().safe().nullable().optional(),
  noticeDeadline: z.string().datetime({ offset: true }).nullable().optional(),
  requirements: z.array(z.object({
    type: z.string().max(30), maxAgeDays: z.number().int().min(1).max(3650).nullable(),
  })).max(30).optional(),
  selectedDocuments: z.array(z.object({
    id: z.number().int().positive().safe(), version: z.string().min(1).max(60),
  })).max(300).optional(),
  items: z.array(z.object({
    number: z.string().trim().max(20),
    description: z.string().trim().max(1200),
    unit: z.string().trim().max(32),
    quantity: decimal(12, 6),
    unitPrice: decimal(12, 6),
    discount: decimal(3, 6),
    total: decimal(12, 2),
    basis: z.enum(['price', 'total']),
  })).max(MAX_PROPOSAL_ITEMS),
});

export function readProposalDraftInput(body: unknown) {
  const result = draftInput.safeParse(body);
  if (!result.success) throw new RequestInputError('Confira o nome da proposta e os valores, quantidades e limites dos itens.');
  const input = result.data;
  const lines: ProposalLine[] = input.items.map((line, index) => {
    const result = priceProposalLine(line);
    if ('error' in result) throw new RequestInputError('Item ' + (index + 1) + '. ' + result.error);
    return result.line;
  });
  const requirements = input.requirements?.map(({ type, maxAgeDays }) => {
    const entry = findDocumentType(type);
    if (!entry) throw new RequestInputError('Confira o tipo exigido para a habilitação.');
    return { type: entry.id, maxAgeDays };
  });
  if (requirements && new Set(requirements.map(({ type }) => type)).size !== requirements.length) {
    throw new RequestInputError('Informe cada tipo de documento exigido uma vez.');
  }
  if (input.selectedDocuments && new Set(input.selectedDocuments.map(({ id }) => id)).size !== input.selectedDocuments.length) {
    throw new RequestInputError('Há arquivos selecionados mais de uma vez.');
  }
  return {
    ...input, items: lines, requirements,
    referenceDate: input.referenceDate === undefined ? undefined : readDocumentDate(input.referenceDate, 'Data de conferência'),
  };
}

export async function listProposalDrafts(db: TendersDb, accountId: number) {
  return db.select({ ...draftFields, adaptationId: adaptedDraft.id }).from(drafts)
    .leftJoin(adaptedDraft, and(eq(adaptedDraft.accountId, drafts.accountId), eq(adaptedDraft.originalId, drafts.id)))
    .where(and(eq(drafts.accountId, accountId), isNull(drafts.originalId)))
    .orderBy(desc(sql`greatest(${drafts.updatedAt}, ${adaptedDraft.updatedAt})`), asc(drafts.id));
}

const proposalDocumentFields = {
  id: documents.id, type: documents.type, personId: documents.personId, fileName: documents.fileName,
  issuedOn: documents.issuedOn, validUntil: documents.validUntil, reviewOn: documents.reviewOn,
  updatedAt: documents.updatedAt, supersededAt: documents.supersededAt,
  signatureConfirmedAt: documents.signatureConfirmedAt,
};

async function readDraft(db: TendersDb, accountId: number, id: string) {
  const draft = alias(drafts, 'draft');
  const [head] = await db.select({
    id: draft.id, title: draft.title, revision: draft.revision, updatedAt: draft.updatedAt, noticeId: draft.noticeId,
    referenceDate: draft.referenceDate, noticeDeadline: draft.noticeDeadline, originalId: draft.originalId, adaptationId: adaptedDraft.id,
    representativeId: draft.representativeId,
    requirements: draft.requirements, currentDeadline: notices.proposalClosesAt,
  }).from(draft).leftJoin(notices, eq(draft.noticeId, notices.id))
    .leftJoin(adaptedDraft, and(eq(adaptedDraft.accountId, draft.accountId), eq(adaptedDraft.originalId, draft.id)))
    .where(and(eq(draft.accountId, accountId), eq(draft.id, id))).for('share', { of: draft });
  if (!head) throw new RequestInputError('Proposta não encontrada.', 404);
  const [lines, selectedDocuments] = await Promise.all([
    db.select(itemFields).from(items).where(and(eq(items.accountId, accountId), eq(items.draftId, id))).orderBy(asc(items.position)),
    db.select(proposalDocumentFields).from(selections)
      .innerJoin(documents, and(eq(documents.id, selections.documentId), eq(documents.accountId, selections.accountId)))
      .where(and(eq(selections.accountId, accountId), eq(selections.draftId, id)))
      .orderBy(asc(documents.id)),
  ]);
  return {
    ...head, noticeDeadline: toBrasiliaIso(head.noticeDeadline), currentDeadline: toBrasiliaIso(head.currentDeadline),
    items: lines, selectedDocuments: selectedDocuments.map(({ updatedAt, ...row }) => ({ ...row, version: updatedAt })),
  };
}

export function getProposalDraft(db: TendersDb, accountId: number, id: string) {
  return db.transaction((tx) => readDraft(tx, accountId, id));
}

export function createProposalAdaptation(db: TendersDb, accountId: number, id: string, revision: number) {
  return db.transaction(async (tx) => {
    const [source] = await tx.select({ originalId: drafts.originalId, revision: drafts.revision })
      .from(drafts).where(and(eq(drafts.accountId, accountId), eq(drafts.id, id))).for('update');
    if (!source) throw new RequestInputError('Proposta não encontrada.', 404);
    if (source.originalId) throw new RequestInputError('Abra a proposta original para criar uma readequação.', 409);
    const [existing] = await tx.select({ id: drafts.id }).from(drafts)
      .where(and(eq(drafts.accountId, accountId), eq(drafts.originalId, id)));
    if (existing) return readDraft(tx, accountId, existing.id);
    if (source.revision !== revision) {
      throw new RequestInputError('A proposta foi atualizada. Reabra a proposta original para criar a readequada.', 409);
    }

    const original = await readDraft(tx, accountId, id);
    const adaptationId = randomUUID();
    await tx.insert(drafts).values({
      accountId, id: adaptationId, originalId: id, title: original.title, noticeId: original.noticeId,
      requirements: original.requirements, referenceDate: original.referenceDate, noticeDeadline: original.noticeDeadline,
      representativeId: original.representativeId,
    });
    if (original.items.length) {
      await tx.insert(items).values(original.items.map((line, position) => ({ ...line, accountId, draftId: adaptationId, position })));
    }
    if (original.selectedDocuments.length) {
      await tx.insert(selections).values(original.selectedDocuments.map(({ id: documentId }) => ({ accountId, draftId: adaptationId, documentId })));
    }
    return readDraft(tx, accountId, adaptationId);
  });
}

async function replaceSelections(
  db: TendersDb, accountId: number, draftId: string, noticeId:number|null,
  picks: NonNullable<ReturnType<typeof readProposalDraftInput>['selectedDocuments']>,
) {
  const existing = await db.select({ id: selections.documentId }).from(selections)
    .innerJoin(documents, and(eq(documents.id, selections.documentId), eq(documents.accountId, selections.accountId)))
    .where(and(eq(selections.accountId, accountId), eq(selections.draftId, draftId)));
  const saved = new Set(existing.map(({ id }) => id));
  const wanted = new Set(picks.map(({ id }) => id));
  const additions = picks.filter(({ id }) => !saved.has(id));
  if (additions.length) {
    const rows = await db.select({
      id: documents.id,origin:documents.originNoticeId, updatedAt: documents.updatedAt, supersededAt: documents.supersededAt,
    }).from(documents)
      .where(and(eq(documents.accountId, accountId), inArray(documents.id, additions.map(({ id }) => id))))
      .orderBy(asc(documents.id)).for('update');
    const byId = new Map(rows.map((row) => [row.id, row]));
    if (rows.length !== additions.length||rows.some(row=>row.origin&&row.origin!==noticeId)) throw new RequestInputError('Documento não encontrado.', 404);
    if (additions.some(({ id, version }) => byId.get(id)?.supersededAt || byId.get(id)?.updatedAt !== version)) {
      throw new RequestInputError('Um documento mudou após a seleção. Recarregue a lista e selecione a via novamente.', 409);
    }
    await db.insert(selections).values(additions.map(({ id }) => ({ accountId, draftId, documentId: id })));
  }
  const removed = existing.filter(({ id }) => !wanted.has(id)).map(({ id }) => id);
  if (removed.length) {
    await db.delete(selections).where(and(eq(selections.accountId, accountId), eq(selections.draftId, draftId),
      inArray(selections.documentId, removed)));
  }
}

export async function saveProposalDraft(
  db: TendersDb, accountId: number, id: string, input: ReturnType<typeof readProposalDraftInput>,
) {
  return db.transaction(async (tx) => {
    const filter = and(eq(drafts.accountId, accountId), eq(drafts.id, id));
    const [existing] = input.revision === 0 ? [] : await tx.select({
      revision: drafts.revision, noticeId: drafts.noticeId, noticeDeadline: drafts.noticeDeadline,
    }).from(drafts).where(filter).for('update');
    if (input.revision !== 0 && !existing) throw new RequestInputError('Proposta não encontrada.', 404);
    if (existing && existing.revision !== input.revision) {
      throw new RequestInputError('A proposta foi atualizada. Abra a versão salva antes de substituir os dados.', 409);
    }
    const noticeId = existing ? existing.noticeId : input.noticeId ?? null;
    if (existing && input.noticeId !== undefined && input.noticeId !== noticeId) {
      throw new RequestInputError('O edital desta proposta foi alterado. Abra a versão salva e tente novamente.', 409);
    }
    if (noticeId && !existing) {
      const [tracking] = await tx.select({ noticeId: trackings.noticeId }).from(trackings)
        .where(and(eq(trackings.accountId, accountId), eq(trackings.noticeId, noticeId), eq(trackings.status, 'PARTICIPAR')))
        .for('share');
      if (!tracking) throw new RequestInputError('Marque o edital em Vou participar para montar uma proposta.', 409);
    }
    if (!noticeId && !existing && (input.selectedDocuments?.length || input.requirements?.length)) {
      throw new RequestInputError('Vincule a proposta a um edital para selecionar os documentos.');
    }
    let noticeDeadline: string | null | undefined;
    if (noticeId && input.noticeDeadline !== undefined) {
      const [notice] = await tx.select({ deadline: notices.proposalClosesAt }).from(notices).where(eq(notices.id, noticeId)).limit(1);
      const matchesReviewedDeadline = existing && input.noticeDeadline === toBrasiliaIso(existing.noticeDeadline);
      if (!notice || (input.noticeDeadline !== toBrasiliaIso(notice.deadline) && !matchesReviewedDeadline)) {
        throw new RequestInputError('O prazo do edital mudou. Reabra a proposta para conferir a data.', 409);
      }
      noticeDeadline = input.noticeDeadline;
    }
    if (input.representativeId) {
      const [representative] = await tx.select({ id: people.id }).from(people).where(and(
        eq(people.accountId, accountId), eq(people.id, input.representativeId),
        arrayOverlaps(people.roles, ['REPRESENTANTE_LEGAL', 'PROCURADOR']),
      )).for('share');
      if (!representative) throw new RequestInputError('Escolha um representante da empresa.', 422);
    }
    const changes = { title: input.title, referenceDate: input.referenceDate, noticeDeadline,
      requirements: input.requirements, representativeId: input.representativeId };
    const [draft] = input.revision === 0
      ? await tx.insert(drafts).values({ accountId, id, noticeId, ...changes }).onConflictDoNothing().returning(draftFields)
      : await tx.update(drafts).set({ ...changes, revision: sql`${drafts.revision} + 1`, updatedAt: sql`now()` })
        .where(and(filter, eq(drafts.revision, input.revision))).returning(draftFields);
    if (!draft) {
      throw new RequestInputError('A proposta foi atualizada. Abra a versão salva antes de substituir os dados.', 409);
    }
    if (input.revision !== 0) await tx.delete(items).where(and(eq(items.accountId, accountId), eq(items.draftId, id)));
    if (input.items.length) {
      await tx.insert(items).values(input.items.map((line, position) => ({ ...line, accountId, draftId: id, position })));
    }
    if (input.selectedDocuments !== undefined) await replaceSelections(tx, accountId, id, noticeId, input.selectedDocuments);
    const data = await readDraft(tx, accountId, id);
    return { ...data, items: input.items };
  });
}

export async function associateDraft(db:TendersDb,accountId:number,id:string,noticeId:number,revision:number){
 return db.transaction(async tx=>{
 const [participating]=await tx.select({id:trackings.noticeId}).from(trackings).where(and(eq(trackings.accountId,accountId),eq(trackings.noticeId,noticeId),eq(trackings.status,'PARTICIPAR'))).for('share');
 if(!participating)throw new RequestInputError('Marque o edital em Vou participar.',409);
 const [original]=await tx.select({revision:drafts.revision,notice:drafts.noticeId,source:drafts.originalId}).from(drafts)
 .where(and(eq(drafts.accountId,accountId),eq(drafts.id,id))).for('update');
 if(!original||original.notice||original.source||original.revision!==revision)throw new RequestInputError('A proposta já foi vinculada ou alterada.',409);
 const updated=await tx.update(drafts).set({noticeId,revision:sql`${drafts.revision}+1`,updatedAt:sql`now()`})
 .where(and(eq(drafts.accountId,accountId),sql`${drafts.noticeId} is null`,sql`(${drafts.id}=${id} or ${drafts.originalId}=${id})`)).returning({id:drafts.id});
 return updated;
 });
}
