import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { TendersDb } from '../collector/database';
import { tenderProposalDrafts as drafts, tenderProposalItems as items } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { MAX_PROPOSAL_ITEMS, priceProposalLine, type ProposalLine } from './proposalPricing';

const draftFields = { id: drafts.id, title: drafts.title, revision: drafts.revision, updatedAt: drafts.updatedAt };
const itemFields = {
  number: items.number, description: items.description, unit: items.unit, quantity: items.quantity,
  unitPrice: items.unitPrice, discount: items.discount, total: items.total, basis: items.basis,
};
const decimal = (integerDigits: number, scale: number) =>
  z.string().regex(new RegExp('^\\d{1,' + integerDigits + '}(?:\\.\\d{1,' + scale + '})?$')).nullable();

const draftInput = z.object({
  title: z.string().trim().min(1).max(120),
  revision: z.number().int().min(0).max(2_147_483_646),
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
  return { title: input.title, revision: input.revision, items: lines };
}

export async function listProposalDrafts(db: TendersDb, accountId: number) {
  return db.select(draftFields).from(drafts).where(eq(drafts.accountId, accountId))
    .orderBy(desc(drafts.updatedAt), asc(drafts.id));
}

export async function getProposalDraft(db: TendersDb, accountId: number, id: string) {
  const rows = await db.select({ draft: draftFields, item: itemFields }).from(drafts)
    .leftJoin(items, and(eq(items.accountId, drafts.accountId), eq(items.draftId, drafts.id)))
    .where(and(eq(drafts.accountId, accountId), eq(drafts.id, id))).orderBy(asc(items.position));
  const head = rows[0]?.draft;
  if (!head) throw new RequestInputError('Proposta não encontrada.', 404);
  return { ...head, items: rows.flatMap(({ item }) => item ? [item] : []) };
}

export async function saveProposalDraft(
  db: TendersDb, accountId: number, id: string, input: ReturnType<typeof readProposalDraftInput>,
) {
  return db.transaction(async (tx) => {
    const filter = and(eq(drafts.accountId, accountId), eq(drafts.id, id));
    const [draft] = input.revision === 0
      ? await tx.insert(drafts).values({ accountId, id, title: input.title }).onConflictDoNothing().returning(draftFields)
      : await tx.update(drafts).set({ title: input.title, revision: sql`${drafts.revision} + 1`, updatedAt: sql`now()` })
        .where(and(filter, eq(drafts.revision, input.revision))).returning(draftFields);
    if (!draft) {
      const [existing] = await tx.select({ revision: drafts.revision }).from(drafts).where(filter);
      if (!existing) throw new RequestInputError('Proposta não encontrada.', 404);
      throw new RequestInputError('A proposta foi atualizada. Abra a versão salva antes de substituir os dados.', 409);
    }
    if (input.revision !== 0) await tx.delete(items).where(and(eq(items.accountId, accountId), eq(items.draftId, id)));
    if (input.items.length) {
      await tx.insert(items).values(input.items.map((line, position) => ({ ...line, accountId, draftId: id, position })));
    }
    return { ...draft, items: input.items };
  });
}
