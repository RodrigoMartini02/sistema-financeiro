import { randomUUID } from 'node:crypto';
import { and, desc, eq, or, ilike, sql, isNull, isNotNull, ne } from 'drizzle-orm';
import type { z } from 'zod';
import type { TendersDb } from '../collector/database';
import type { ObjectStorage } from '../objectStorage';
import {
  commercialQuotes as heads,
  quoteSequences as sequences,
  quoteRevisions as revisions,
  quoteEvents as events,
} from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { unavailable, conflict, likeSearch } from './commercialInput';
import { readCommercialFile, withCommercialFiles } from './commercialFiles';
import { toBrasiliaIso } from './dates';
import { captureQuote } from './commercialSnapshot';
import { getSheet } from './commercialPrices';
import {
  calculateProposal,
  quotePrices,
  expiration,
  currentStatus,
  checkIssue,
  type QuoteInput,
  type QuoteLock,
  type QuoteDetail,
  type QuoteSummary,
  type DisplayStatus,
  type issueInput,
  type stateInput,
  type quoteFilters,
} from './commercialQuote';

const summary = {
  id: heads.id,
  year: heads.year,
  number: heads.number,
  revision: revisions.revision,
  customerName: revisions.customerName,
  title: revisions.title,
  total: revisions.total,
  status: revisions.status,
  date: revisions.date,
  expires: revisions.expires,
  pdfId: revisions.pdfId,
  wordId: revisions.wordId,
};
const match = (account: number, id: string, revision: number) =>
  and(eq(revisions.accountId, account), eq(revisions.id, id), eq(revisions.revision, revision));
export async function listQuotes(
  db: TendersDb,
  account: number,
  today: string,
  filters: z.infer<typeof quoteFilters>,
): Promise<QuoteSummary[]> {
  const { q, page, status, customerId } = filters;
  const pattern = likeSearch(q);
  const display = sql<DisplayStatus>`case when ${revisions.status} not in ('approved','rejected') and ${revisions.expires} < ${today} then 'expired' else ${revisions.status} end`;
  return db
    .select({ ...summary, status: display })
    .from(heads)
    .innerJoin(
      revisions,
      and(eq(revisions.accountId, account), eq(revisions.id, heads.id), eq(revisions.revision, heads.revision)),
    )
    .where(
      and(
        eq(heads.accountId, account),
        status ? eq(display, status) : undefined,
        customerId ? or(eq(revisions.customerId, customerId), eq(revisions.unitId, customerId)) : undefined,
        q
          ? or(
              ilike(revisions.customerName, pattern),
              ilike(revisions.title, pattern),
              ilike(sql`concat(${heads.number},'/',${heads.year})`, pattern),
            )
          : undefined,
      ),
    )
    .orderBy(desc(heads.year), desc(heads.number))
    .limit(21)
    .offset(page * 20);
}
async function readRevision(db: TendersDb, account: number, id: string, revision?: number) {
  const [record] = await db
    .select({ ...summary, current: heads.revision, change: heads.change, snapshot: revisions.snapshot })
    .from(heads)
    .innerJoin(
      revisions,
      and(
        eq(revisions.accountId, account),
        eq(revisions.id, heads.id),
        eq(revisions.revision, revision ?? heads.revision),
      ),
    )
    .where(and(eq(heads.accountId, account), eq(heads.id, id)));
  if (!record) throw unavailable();
  return record;
}
export async function getQuote(
  db: TendersDb,
  account: number,
  id: string,
  today: string,
  revision?: number,
): Promise<QuoteDetail> {
  const record = await readRevision(db, account, id, revision);
  const rows = await db
    .select({
      revision: revisions.revision,
      status: revisions.status,
      expires: revisions.expires,
      date: revisions.date,
      total: revisions.total,
      pdfId: revisions.pdfId,
    })
    .from(revisions)
    .where(and(eq(revisions.accountId, account), eq(revisions.id, id), isNotNull(revisions.pdfId)))
    .orderBy(desc(revisions.revision));
  const changes = await db
    .select({ revision: events.revision, change: events.change, at: events.at, action: events.action })
    .from(events)
    .where(and(eq(events.accountId, account), eq(events.id, id), ne(events.action, 'draft')))
    .orderBy(desc(events.change));
  return {
    ...record,
    status: currentStatus(record.status, record.expires, today),
    history: rows.map((row) => ({
      ...row,
      pdfId: row.pdfId!,
      status: currentStatus(row.status, row.expires, today),
    })),
    events: changes.map((event) => ({ ...event, at: toBrasiliaIso(event.at) ?? event.at })),
  };
}
async function allocate(db: TendersDb, accountId: number, year: number) {
  const [sequence] = await db
    .insert(sequences)
    .values({ accountId, year, last: 1 })
    .onConflictDoUpdate({
      target: [sequences.accountId, sequences.year],
      set: { last: sql`${sequences.last} + 1` },
      setWhere: eq(sequences.accountId, accountId),
    })
    .returning({ number: sequences.last });
  const head = { accountId, year, number: sequence!.number, id: randomUUID(), revision: 1, change: 1 };
  await db.insert(heads).values(head);
  return head;
}
// A mesma trava serializa novas revisões, emissões e mudanças manuais de situação.
async function advance(db: TendersDb, account: number, id: string, lock: QuoteLock, revise = false) {
  const [head] = await db
    .update(heads)
    .set({ change: lock.change + 1, revision: lock.revision + (revise ? 1 : 0) })
    .where(
      and(
        eq(heads.accountId, account),
        eq(heads.id, id),
        eq(heads.change, lock.change),
        eq(heads.revision, lock.revision),
      ),
    )
    .returning();
  if (!head) throw conflict();
  return head;
}
async function recordEvent(
  db: TendersDb,
  head: typeof heads.$inferSelect,
  actorId: number,
  action: Exclude<typeof events.$inferSelect.action, 'draft'>,
) {
  const { accountId, id, revision, change } = head;
  await db.insert(events).values({ accountId, id, revision, change, actorId, action });
  return { id, revision, change };
}
export async function saveQuote(
  db: TendersDb,
  accountId: number,
  actorId: number,
  input: QuoteInput,
  previous?: QuoteLock & { id: string },
) {
  return db.transaction(async (tx) => {
    if (previous) {
      const prior = await readRevision(tx, accountId, previous.id);
      if (prior.snapshot.input.customerId !== input.customerId)
        throw new RequestInputError('Inicie outro orçamento para mudar o cliente.');
    }
    const snapshot = await captureQuote(tx, accountId, input, actorId);
    const { customerId, unitId, tableId, version, date, title } = snapshot.input;
    const head = previous
      ? await advance(tx, accountId, previous.id, previous, true)
      : await allocate(tx, accountId, Number(date.slice(0, 4)));
    await tx
      .insert(revisions)
      .values({
        accountId,
        id: head.id,
        revision: head.revision,
        customerId,
        unitId,
        tableId,
        version,
        date,
        title,
        expires: expiration(date, input.validDays),
        customerName: snapshot.values['customer.displayName'] || snapshot.values['customer.name']!,
        status: 'draft',
        total: snapshot.prices.total,
        snapshot,
      });
    // A revisão mantém o trabalho em andamento. Só a emissão registra o PDF no histórico.
    return { id: head.id, revision: head.revision, change: head.change };
  });
}
export async function issueQuote(
  db: TendersDb,
  files: ObjectStorage | null,
  account: number,
  actor: number,
  id: string,
  today: string,
  body: z.infer<typeof issueInput>,
) {
  const record = await readRevision(db, account, id);
  if (record.pdfId || record.revision !== body.revision || record.change !== body.change) throw conflict();
  if (record.expires < today)
    throw new RequestInputError('Orçamento vencido. Atualize a validade em uma nova revisão.');
  const { input, prices, values, template } = record.snapshot;
  if (template?.missing.length) throw new RequestInputError('Complete os campos do modelo antes de emitir.');
  if (!values['company.name'] || !values['company.cnpj'])
    throw new RequestInputError('Complete o cadastro da empresa e crie uma nova revisão.');
  // A emissão usa os itens congelados. Apenas o formato legado depende da tabela.
  const calculated = input.items ? calculateProposal(input.items).prices :
    quotePrices(await getSheet(db, account, input.tableId!, input.version!), input.population ?? null, input.months, input.lines);
  checkIssue(calculated, prices);
  const pdf = await readCommercialFile(body.pdf, 'pdf');
  return withCommercialFiles(db, files, account, [pdf], async (tx) => {
    const head = await advance(tx, account, id, body);
    const [updated] = await tx
      .update(revisions)
      .set({ pdfId: pdf.info.id })
      .where(and(match(account, id, body.revision), isNull(revisions.pdfId)))
      .returning({ id: revisions.id });
    if (!updated) throw conflict();
    return recordEvent(tx, head, actor, 'issued');
  });
}
export async function changeStatus(
  db: TendersDb,
  account: number,
  actor: number,
  id: string,
  today: string,
  body: z.infer<typeof stateInput>,
) {
  return db.transaction(async (tx) => {
    const head = await advance(tx, account, id, body);
    const record = await readRevision(tx, account, id);
    if (
      !record.pdfId ||
      record.expires < today ||
      ['approved', 'rejected'].includes(record.status) ||
      body.status === record.status
    )
      throw new RequestInputError('Emita o PDF ou crie uma nova revisão para alterar a situação.');
    await tx
      .update(revisions)
      .set({ status: body.status })
      .where(match(account, id, body.revision));
    return recordEvent(tx, head, actor, body.status);
  });
}
