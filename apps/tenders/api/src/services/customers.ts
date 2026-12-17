import { and, eq, or, ne, isNull, desc, ilike, sql, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { TendersDb } from '../collector/database';
import { customers as c, customerNotices as links, tenderNotices as notices } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { IBGE_MUNICIPALITIES } from './domainLists';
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
const cities = new Map(IBGE_MUNICIPALITIES.map((city) => [city.code, city]));
export function customerMunicipality(code: string) {
  const city = cities.get(code);
  if (!city) throw new RequestInputError('Selecione um município da lista.');
  return city;
}

const city = sql<string>`btrim(coalesce(${c.profile}->>'city', ''))`;
const state = sql<string>`upper(btrim(coalesce(${c.profile}->>'state', '')))`;
const displayName = sql<string>`coalesce(${c.profile}->>'displayName', ${c.legalName})`;
// Normalizar também as fichas anteriores ao código IBGE, sem atualizar registros em leitura.
function folded(value: SQL | string) {
  return sql<string>`translate(lower(${value}), 'áàãâäéèêëíìîïóòõôöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
}
const municipality = sql<string>`concat_ws('/', ${city}, nullif(${state}, ''))`;
const optionFields = {
  id: c.id,
  cnpj: c.cnpj,
  legalName: c.legalName,
  displayName: displayName.as('display_name'),
  entityType: sql<string>`${c.profile}->>'entityType'`.as('entity_type'),
  city: city.as('city'),
  state: state.as('state'),
};
function matchingCustomers(account: number, q: string, archived: boolean) {
  const pattern = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  const names = sql`concat_ws(' ', ${displayName}, ${c.legalName}, ${c.profile}->>'tradeName', ${city}, ${state})`;
  return and(
    eq(c.accountId, account),
    eq(c.archived, archived),
    q
      ? or(
          ilike(folded(names), folded(pattern)),
          /^[\d./-]+$/.test(q) && /\d/.test(q) ? ilike(c.cnpj, '%' + q.replace(/\D/g, '') + '%') : undefined,
        )
      : undefined,
  );
}

export async function searchCustomers(
  db: TendersDb,
  account: number,
  q: string,
  archived: boolean,
  page: number,
  parentId?: string,
  location?: string,
) {
  return db
    .select(optionFields)
    .from(c)
    .where(
      and(
        matchingCustomers(account, q, archived),
        parentId ? eq(c.parentId, parentId) : undefined,
        location ? eq(municipality, location) : undefined,
      ),
    )
    .orderBy(displayName, city, state, c.id)
    .limit(21)
    .offset(page * 20);
}

export async function customerMunicipalities(db: TendersDb, account: number) {
  const locations = await db
    .selectDistinct({ name: municipality.as('location') })
    .from(c)
    .where(and(eq(c.accountId, account), ne(city, '')))
    .orderBy(municipality);
  return locations.map(({ name }) => name);
}

export async function saveCustomer(
  db: TendersDb,
  account: number,
  id: string | undefined,
  input: CustomerInput,
) {
  const { revision, ...data } = input;
  if (data.profile.municipalityCode) {
    const { name, state } = customerMunicipality(data.profile.municipalityCode);
    data.profile = { ...data.profile, city: name, state };
  } else if (!id) throw new RequestInputError('Selecione o município.');
  if (!!id !== !!revision) throw new RequestInputError('Confira a versão da ficha.');
  const duplicate = 'Este cliente já foi cadastrado no município. Confira também os arquivados.';
  try {
    return await db.transaction(async (tx) => {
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
      // Abas anteriores omitem os campos novos. Apenas null explícito os limpa.
      if (current) {
        const { revenueCents, fleetSize, employees } = current.profile;
        data.profile = { revenueCents, fleetSize, employees, ...data.profile };
      }
      if (current?.cnpj && current.cnpj !== data.cnpj)
        throw new RequestInputError('O CNPJ já registrado não pode ser substituído.');
      if (current?.profile.municipalityCode && !data.profile.municipalityCode)
        throw new RequestInputError('Selecione o município.');
      if (data.parentId) {
        const parent = rows.find((r) => r.id === data.parentId);
        if (
          !parent ||
          parent.id === id ||
          parent.parentId ||
          (parent.archived && parent.id !== current?.parentId)
        )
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
        if (!created) throw new RequestInputError(duplicate, 409);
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
  } catch (error) {
    const cause = error instanceof Error && error.cause ? error.cause : error;
    if (
      cause &&
      typeof cause === 'object' &&
      'constraint' in cause &&
      cause.constraint === 'uq_cliente_destinatario'
    )
      throw new RequestInputError(duplicate, 409);
    throw error;
  }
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
  const matches = match
    ? await db
        .select(columns)
        .from(c)
        .where(and(eq(c.accountId, account), eq(c.archived, false), match))
        .limit(2)
    : [];
  return {
    notice,
    customer: matches.length === 1 ? matches[0] : null,
    ambiguous: matches.length > 1,
    manual: !!override,
  };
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
    if ((!customer.cnpj || customer.cnpj !== notice.cnpj) && !confirmMismatch)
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
  const shared = customer.cnpj
    ? await db
        .select({ id: c.id })
        .from(c)
        .where(and(eq(c.accountId, account), eq(c.cnpj, customer.cnpj), ne(c.id, id), eq(c.archived, false)))
        .limit(1)
    : [];
  const inferred =
    customer.cnpj && !customer.archived && !shared.length
      ? and(isNull(links.noticeId), eq(notices.agencyCnpj, customer.cnpj))
      : undefined;
  const bids = await db
    .select(noticeColumns)
    .from(notices)
    .leftJoin(links, and(eq(links.accountId, account), eq(links.noticeId, notices.id)))
    .where(or(eq(links.customerId, id), inferred))
    .orderBy(desc(notices.id))
    .offset(page * 20)
    .limit(21);
  return { bids };
}
