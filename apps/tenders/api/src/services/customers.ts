import { and, eq, or, inArray, isNull, desc, ilike, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { TendersDb } from '../collector/database';
import {
  customers as c,
  customerNotices as links,
  tenderNotices as notices,
  studioVersions as docs,
} from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import type { CustomerInput } from './customerInput';

const columns = {
  id: c.id,
  cnpj: c.cnpj,
  legalName: c.legalName,
  parentId: c.parentId,
  archived: c.archived,
  profile: c.profile,
  revision: c.revision,
};
export async function getCustomer(db: TendersDb, account: number, id: string) {
  const [row] = await db
    .select(columns)
    .from(c)
    .where(and(eq(c.accountId, account), eq(c.id, id)));
  if (!row) throw new RequestInputError('Cliente não encontrado.', 404);
  return row;
}
export async function searchCustomers(
  db: TendersDb,
  account: number,
  q: string,
  archived: boolean,
  page: number,
  parentId?: string,
) {
  const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  return db
    .select({
      id: c.id,
      cnpj: c.cnpj,
      legalName: c.legalName,
      city: sql<string>`${c.profile}->>'city'`,
      state: sql<string>`${c.profile}->>'state'`,
    })
    .from(c)
    .where(
      and(
        eq(c.accountId, account),
        eq(c.archived, archived),
        parentId ? eq(c.parentId, parentId) : undefined,
        q
          ? or(
              ilike(c.legalName, pattern),
              ilike(sql`${c.profile}->>'tradeName'`, pattern),
              ilike(sql`${c.profile}->>'city'`, pattern),
              /^[\d./-]+$/.test(q) && /\d/.test(q) ? ilike(c.cnpj, '%' + q.replace(/\D/g, '') + '%') : undefined,
            )
          : undefined,
      ),
    )
    .orderBy(c.legalName, c.id)
    .limit(21)
    .offset(page * 20);
}
export async function saveCustomer(db: TendersDb, account: number, id: string | undefined, input: CustomerInput) {
  const { revision, ...data } = input;
  if (!!id !== !!revision) throw new RequestInputError('Confira a versão da ficha.');
  return db.transaction(async (tx) => {
    // Só um nível de entidades. Bloquear as duas pontas em ordem estável.
    const ids = [id, data.parentId].filter((v): v is string => !!v);
    const rows = ids.length
      ? await tx
          .select(columns)
          .from(c)
          .where(and(eq(c.accountId, account), or(...ids.map((value) => eq(c.id, value)))))
          .orderBy(c.id)
          .for('update')
      : [];
    const current = rows.find((r) => r.id === id);
    if (id && (!current || current.revision !== revision))
      throw new RequestInputError('Ficha indisponível ou modificada. Reabra para continuar.', 409);
    if (current && current.cnpj !== data.cnpj)
      throw new RequestInputError('O CNPJ identifica o cliente e não pode ser substituído.');
    if (data.parentId) {
      const parent = rows.find((r) => r.id === data.parentId);
      if (!parent || parent.id === id || parent.parentId || (parent.archived && parent.id !== current?.parentId))
        throw new RequestInputError('Selecione uma entidade principal ativa e independente.');
      if (id) {
        const [child] = await tx
          .select({ id: c.id })
          .from(c)
          .where(and(eq(c.accountId, account), eq(c.parentId, id)))
          .limit(1);
        if (child) throw new RequestInputError('Este cliente já é uma entidade principal.');
      }
    }
    if (!id) {
      const [created] = await tx
        .insert(c)
        .values({ ...data, accountId: account, id: randomUUID() })
        .onConflictDoNothing()
        .returning(columns);
      if (!created) throw new RequestInputError('CNPJ já cadastrado. Confira também os clientes arquivados.', 409);
      return created;
    }
    const [updated] = await tx
      .update(c)
      .set({ ...data, revision: revision + 1 })
      .where(and(eq(c.accountId, account), eq(c.id, id), eq(c.revision, revision)))
      .returning(columns);
    if (!updated) throw new RequestInputError('Reabra a ficha para atualizar.', 409);
    return updated;
  });
}
const noticeColumns = {
  id: notices.id,
  agency: notices.agencyName,
  cnpj: notices.agencyCnpj,
  number: notices.purchaseNumber,
  city: notices.cityName,
  state: notices.state,
  mode: notices.modalityName,
  year: notices.purchaseYear,
};
export async function noticeCustomer(db: TendersDb, account: number, noticeId: number) {
  const [row] = await db
    .select({ ...noticeColumns, override: links.noticeId, customerId: links.customerId })
    .from(notices)
    .leftJoin(links, and(eq(links.accountId, account), eq(links.noticeId, notices.id)))
    .where(eq(notices.id, noticeId));
  if (!row) throw new RequestInputError('Edital não encontrado.', 404);
  const { override, customerId, ...notice } = row;
  const match = override
    ? customerId
      ? eq(c.id, customerId)
      : undefined
    : row.cnpj
      ? eq(c.cnpj, row.cnpj)
      : undefined;
  const [customer] = match
    ? await db
        .select(columns)
        .from(c)
        .where(and(eq(c.accountId, account), eq(c.archived, false), match))
    : [];
  return { notice, customer: customer ?? null, manual: !!override };
}
export async function linkNotice(
  db: TendersDb,
  account: number,
  noticeId: number,
  customerId: string | null,
  confirmMismatch: boolean,
) {
  const { notice } = await noticeCustomer(db, account, noticeId);
  if (customerId) {
    const customer = await getCustomer(db, account, customerId);
    if (customer.archived) throw new RequestInputError('Reative o cliente antes de vincular.');
    if (customer.cnpj !== notice.cnpj && !confirmMismatch)
      throw new RequestInputError('CNPJ ausente ou divergente. Confirme o vínculo manual.', 409);
  }
  await db
    .insert(links)
    .values({ accountId: account, noticeId, customerId })
    .onConflictDoUpdate({ target: [links.accountId, links.noticeId], set: { customerId } });
  return noticeCustomer(db, account, noticeId);
}
export async function customerHistory(db: TendersDb, account: number, id: string, page: number) {
  const customer = await getCustomer(db, account, id);
  const linked = or(eq(links.customerId, id), and(isNull(links.noticeId), eq(notices.agencyCnpj, customer.cnpj)));
  const manual = db
    .select({ id: links.noticeId })
    .from(links)
    .where(and(eq(links.accountId, account), eq(links.customerId, id)));
  const bids = await db
    .select(noticeColumns)
    .from(notices)
    .leftJoin(links, and(eq(links.accountId, account), eq(links.noticeId, notices.id)))
    .where(and(or(eq(notices.agencyCnpj, customer.cnpj), inArray(notices.id, manual)), linked))
    .orderBy(desc(notices.id))
    .offset(page * 20)
    .limit(21);
  const documents = await db
    .select({ id: docs.id, title: docs.title, issued: sql<boolean>`${docs.pdfId} is not null` })
    .from(docs)
    .leftJoin(notices, eq(docs.noticeId, notices.id))
    .leftJoin(links, and(eq(links.accountId, account), eq(links.noticeId, notices.id)))
    .where(
      and(
        eq(docs.accountId, account),
        eq(docs.current, true),
        eq(docs.kind, 'document'),
        or(eq(sql`${docs.payload}->>'customerId'`, id), and(isNull(sql`${docs.payload}->>'customerId'`), linked)),
      ),
    )
    .orderBy(desc(docs.updatedAt), docs.id)
    .offset(page * 20)
    .limit(21);
  return { bids, documents };
}
