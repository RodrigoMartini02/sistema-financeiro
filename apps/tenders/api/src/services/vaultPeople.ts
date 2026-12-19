import { and, asc, count, eq, exists, ilike, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { accountMembers, accounts, users } from '../db/identity';
import { tenderDocuments, tenderDocumentTypes, tenderPeople, tenderSanctionChecks } from '../db/schema';
import { COMPANY_PARTNER_ROLES, isCompanyPartnerRole, type CompanyPartnerRole, type PersonRole } from '../domains';
import type { ObjectStorage } from '../objectStorage';
import { isValidCpf } from '../middleware/validation';
import { isUniqueViolation } from '../utils/dbErrors';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { planPartnerImport, readPartnerBatch } from './partnerImport';
import { documentRecencyOrder } from './documentRecency';
import type { PersonChanges, PersonDetails, PersonInput } from './vaultInput';
import { removeDocumentFiles } from './vaultFiles';

// Pessoas ligadas à empresa (item 5, migration 0006): sócios, representantes, procuradores e responsáveis técnicos, com o
// CPF (único na conta) e os papéis. É dado pessoal de terceiros: só o titular da conta lê e altera (as rotas conferem; aqui
// toda leitura e escrita filtra a conta, que vem da sessão e nunca do pedido).

/** Pessoas por conta. */
export const MAX_PEOPLE_PER_ACCOUNT = 50;

const NOT_FOUND_MESSAGE = 'Pessoa não encontrada';
const DUPLICATE_CPF_MESSAGE = 'Já existe uma pessoa com este CPF nesta conta';
const LINK_CONFLICT_MESSAGE = 'Esta pessoa ou este usuário já tem outro vínculo de documentos.';
const CPF_MISMATCH_MESSAGE = 'O CPF do usuário precisa corresponder ao da ficha de documentos.';
const SAVE_FAILED_MESSAGE = 'Não foi possível salvar a pessoa agora.';

export interface PersonView extends PersonDetails {
  id: number;
  userId: number | null;
  name: string;
  /** Só os 11 dígitos; a tela põe a máscara. */
  cpf: string;
  roles: PersonRole[];
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  /** Quantos documentos a pessoa tem no cofre (a tela avisa antes de apagar). */
  documentCount: number;
  createdAt: string | null;
  powerOfAttorneyValidUntil: string | null;
}

export interface PersonList {
  items: PersonView[];
  /** O limite por conta, para a tela mostrar "N de 50". */
  limit: number;
}

type PersonRow = typeof tenderPeople.$inferSelect;

function toView(row: PersonRow, documentCount: number, powerOfAttorneyValidUntil: string | null = null): PersonView {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    cpf: row.cpf,
    roles: row.roles,
    jobTitle: row.jobTitle,
    email: row.email,
    phone: row.phone,
    rg: row.rg,
    rgIssuer: row.rgIssuer,
    rgState: row.rgState,
    nationality: row.nationality,
    maritalStatus: row.maritalStatus,
    occupation: row.occupation,
    zipCode: row.zipCode,
    street: row.street,
    number: row.number,
    complement: row.complement,
    district: row.district,
    city: row.city,
    state: row.state,
    documentCount,
    createdAt: toBrasiliaIso(row.createdAt),
    powerOfAttorneyValidUntil,
  };
}

function ownPerson(accountId: number, personId: number) {
  return and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.id, personId));
}

async function findOwnPerson(db: TendersDb, accountId: number, personId: number): Promise<PersonRow> {
  const [row] = await db.select().from(tenderPeople).where(ownPerson(accountId, personId)).limit(1);
  if (!row) {
    throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
  }
  return row;
}

export async function findPersonForDependent(
  db: TendersDb, accountId: number, personId: number | undefined, userId: number | undefined, cpf: string,
): Promise<PersonRow | undefined> {
  if (personId !== undefined) return findOwnPerson(db, accountId, personId);
  if (userId === undefined) return undefined;
  const [linked] = await db.select().from(tenderPeople)
    .where(and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.userId, userId))).limit(1);
  if (linked) return linked;
  const [unlinked] = await db.select().from(tenderPeople)
    .where(and(eq(tenderPeople.accountId, accountId), isNull(tenderPeople.userId), eq(tenderPeople.cpf, cpf))).limit(1);
  return unlinked;
}

async function assertCpfFree(db: TendersDb, accountId: number, cpf: string, exceptPersonId: number | null): Promise<void> {
  const [existing] = await db
    .select({ id: tenderPeople.id })
    .from(tenderPeople)
    .where(and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.cpf, cpf)))
    .limit(1);
  if (existing && existing.id !== exceptPersonId) {
    throw new RequestInputError(DUPLICATE_CPF_MESSAGE);
  }
}

/** Serializa alterações de CPF e vínculo feitas pelo cofre e pela equipe da mesma conta. */
export async function lockPeopleForAccount(db: TendersDb, accountId: number): Promise<void> {
  await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).for('no key update');
}

async function assertUserLink(db: TendersDb, accountId: number, userId: number, cpf: string): Promise<void> {
  const [user] = await db.select({ document: users.document }).from(users)
    .where(and(eq(users.id, userId), or(
      exists(db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))),
      exists(db.select({ id: accountMembers.id }).from(accountMembers).where(and(
        eq(accountMembers.accountId, accountId), eq(accountMembers.userId, userId), eq(accountMembers.status, 'ativo'),
      ))),
    ))).limit(1);
  if (!user) throw new RequestInputError('Usuário não encontrado nesta conta.', 404);
  const document = user.document?.replace(/\D/g, '') ?? '';
  if (document && document.length !== 14 && document !== cpf) {
    throw new RequestInputError(CPF_MISMATCH_MESSAGE);
  }
}

/** Chamado na transação que cria o login e o vínculo de colaborador. */
export function linkNewTeamMember(
  db: TendersDb, accountId: number, userId: number, cpf: string | null, personId?: number,
): Promise<void> {
  return writingPerson('link', async () => {
    if (!cpf || !isValidCpf(cpf)) {
      if (personId !== undefined) throw new RequestInputError(CPF_MISMATCH_MESSAGE);
      return;
    }
    await lockPeopleForAccount(db, accountId);
    const [person] = await db.select().from(tenderPeople).where(personId === undefined
      ? and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.cpf, cpf))
      : ownPerson(accountId, personId)).limit(1);
    if (!person) {
      if (personId !== undefined) throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
      return;
    }
    if (person.cpf !== cpf) throw new RequestInputError(CPF_MISMATCH_MESSAGE);
    if (person.userId !== null) throw new RequestInputError(LINK_CONFLICT_MESSAGE, 409);
    const [linked] = await db.update(tenderPeople)
      .set({ userId, updatedAt: sql`now()` })
      .where(ownPerson(accountId, person.id))
      .returning({ id: tenderPeople.id });
    if (!linked) throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
  });
}

/** CPF informado pelo colaborador vinculado continua apontando para a ficha que já tem os documentos. */
export async function assertLinkedPersonCpf(db: TendersDb, accountId: number, userId: number, cpf: string): Promise<void> {
  const [person] = await db.select({ cpf: tenderPeople.cpf }).from(tenderPeople)
    .where(and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.userId, userId))).limit(1);
  if (person && person.cpf !== cpf) throw new RequestInputError(CPF_MISMATCH_MESSAGE);
}

/**
 * Roda uma escrita de pessoa sem deixar o CPF ir para o log. O erro do Drizzle traz a consulta com os valores (nome e CPF de
 * terceiros), e a rota registra os erros inesperados: aqui o erro de pedido segue como está, o CPF repetido (corrida entre dois
 * pedidos) vira a mensagem de sempre e qualquer outra falha é registrada só com o código do Postgres e o nome da restrição.
 */
async function writingPerson<T>(operation: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof RequestInputError) {
      throw error;
    }
    if (isUniqueViolation(error)) {
      const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint;
      if (constraint === 'pessoa_conta_usuario_key') throw new RequestInputError(LINK_CONFLICT_MESSAGE, 409);
      throw new RequestInputError(DUPLICATE_CPF_MESSAGE);
    }
    const cause = (error as { cause?: { code?: string; constraint?: string } } | null)?.cause;
    console.error(`Vault person ${operation} failed:`, { code: cause?.code, constraint: cause?.constraint });
    throw new RequestInputError(SAVE_FAILED_MESSAGE, 500);
  }
}

/** Os documentos de cada pessoa da conta, numa consulta só. */
async function countDocumentsByPerson(db: TendersDb, accountId: number): Promise<Map<number, number>> {
  const rows = await db
    .select({ personId: tenderDocuments.personId, total: count() })
    .from(tenderDocuments)
    .where(and(eq(tenderDocuments.accountId, accountId), isNotNull(tenderDocuments.personId)))
    .groupBy(tenderDocuments.personId);
  return new Map(rows.flatMap((row) => (row.personId === null ? [] : [[row.personId, row.total] as const])));
}

async function latestPowerOfAttorneyByPerson(db: TendersDb, accountId: number) {
  const rows = await db.selectDistinctOn([tenderDocuments.personId], {
    personId: tenderDocuments.personId,
    validUntil: tenderDocuments.validUntil,
  }).from(tenderDocuments)
    // Os tipos são da conta: a validade da procuração vem dos tipos de pessoa cujo nome fala em procuração.
    .innerJoin(tenderDocumentTypes, and(eq(tenderDocumentTypes.accountId, tenderDocuments.accountId),
      eq(tenderDocumentTypes.id, tenderDocuments.type), eq(tenderDocumentTypes.owner, 'PESSOA'),
      ilike(tenderDocumentTypes.name, '%procura%')))
    .where(and(eq(tenderDocuments.accountId, accountId),
      isNotNull(tenderDocuments.personId), isNull(tenderDocuments.supersededAt)))
    .orderBy(asc(tenderDocuments.personId), ...documentRecencyOrder);
  return new Map(rows.map(({ personId, validUntil }) => [personId, validUntil]));
}

/** As pessoas da conta, em ordem alfabética. */
export async function listPeople(db: TendersDb, accountId: number): Promise<PersonList> {
  const [rows, documentCounts, validity] = await Promise.all([
    db.select().from(tenderPeople).where(eq(tenderPeople.accountId, accountId)).orderBy(asc(tenderPeople.name), asc(tenderPeople.id)),
    countDocumentsByPerson(db, accountId),
    latestPowerOfAttorneyByPerson(db, accountId),
  ]);
  return {
    items: rows.map((row) => toView(row, documentCounts.get(row.id) ?? 0, validity.get(row.id))),
    limit: MAX_PEOPLE_PER_ACCOUNT,
  };
}

/** Uma transação por lote. Atribuir um papel não altera o login ou os documentos da ficha. */
export function importPartners(db: TendersDb, actor: { accountId: number; userId: number }, body: unknown) {
  const { accountId, userId } = actor;
  const { cnpj, items } = readPartnerBatch(body, MAX_PEOPLE_PER_ACCOUNT);
  return writingPerson('import-partners', () => db.transaction(async tx => {
    await lockPeopleForAccount(tx, accountId);
    const [company] = await tx.select({ document: accounts.document }).from(accounts).where(eq(accounts.id, accountId));
    if (company?.document !== cnpj) throw new RequestInputError('Empresa alterada. Abra novamente o cadastro.', 409);
    const { id, name, cpf, roles } = tenderPeople;
    const people = await tx.select({ id, name, cpf, roles }).from(tenderPeople).where(eq(tenderPeople.accountId, accountId));
    const { create, link, skipped } = planPartnerImport(items, people, MAX_PEOPLE_PER_ACCOUNT);
    if (create.length) {
      await tx.insert(tenderPeople).values(create.map(item => ({
        ...item.details, accountId, createdBy: userId, name: item.name, cpf: item.cpf, roles: [item.role],
      })));
    }
    for (const role of COMPANY_PARTNER_ROLES) {
      const ids = link.filter(item => item.role === role).map(item => item.id);
      if (!ids.length) continue;
      await tx.update(tenderPeople)
        .set({ roles: sql`array_append(${roles}, ${role}::text)`, updatedAt: sql`now()` })
        .where(and(eq(tenderPeople.accountId, accountId), inArray(id, ids)));
    }
    return { created: create.length, linked: link.length, skipped };
  }));
}

/** Cadastra a pessoa na conta (o limite é de 50 e o CPF é único na conta). */
export function createPerson(
  db: TendersDb,
  actor: { accountId: number; userId: number },
  input: PersonInput,
): Promise<PersonView> {
  return writingPerson('create', () => db.transaction(async (tx) => {
    await lockPeopleForAccount(tx, actor.accountId);
    const [existing] = await tx.select({ total: count() }).from(tenderPeople).where(eq(tenderPeople.accountId, actor.accountId));
    if ((existing?.total ?? 0) >= MAX_PEOPLE_PER_ACCOUNT) {
      throw new RequestInputError(`Esta conta já tem ${MAX_PEOPLE_PER_ACCOUNT} pessoas cadastradas. Apague alguma para cadastrar outra.`);
    }
    await assertCpfFree(tx, actor.accountId, input.cpf, null);
    if (input.userId !== undefined) await assertUserLink(tx, actor.accountId, input.userId, input.cpf);
    const [row] = await tx
      .insert(tenderPeople)
      .values({ accountId: actor.accountId, createdBy: actor.userId, ...input })
      .returning();
    if (!row) {
      throw new Error('Pessoa não gravada');
    }
    return toView(row, 0);
  }));
}

/**
 * Altera os campos que vieram; o CPF novo não pode ser de outra pessoa da conta. Pessoa de outra conta: não encontrada. Mudar
 * o CPF apaga as consultas de sanções guardadas da pessoa (item 6), na mesma transação: eram do CPF antigo.
 */
export function changePartnerRole(roles: readonly PersonRole[], partnerRole: CompanyPartnerRole | null): PersonRole[] {
  const next = roles.filter((role) => !isCompanyPartnerRole(role));
  if (partnerRole !== null) return [...next, partnerRole];
  return next.length > 0 ? next : ['EQUIPE'];
}

export function updatePerson(
  db: TendersDb, accountId: number, personId: number, { partnerRole, ...changes }: PersonChanges,
): Promise<PersonView> {
  return writingPerson('update', async () => {
    const row = await db.transaction(async (tx) => {
      await lockPeopleForAccount(tx, accountId);
      const current = await findOwnPerson(tx, accountId, personId);
      const newCpf = changes.cpf !== undefined && changes.cpf !== current.cpf ? changes.cpf : null;
      if (newCpf !== null) await assertCpfFree(tx, accountId, newCpf, personId);
      if (current.userId !== null && changes.userId !== undefined && changes.userId !== current.userId) {
        throw new RequestInputError(LINK_CONFLICT_MESSAGE, 409);
      }
      const userId = changes.userId ?? current.userId;
      if (userId !== null && (changes.userId !== undefined || newCpf !== null)) {
        await assertUserLink(tx, accountId, userId, newCpf ?? current.cpf);
      }
      if (partnerRole !== undefined) changes.roles = changePartnerRole(current.roles, partnerRole);
      const [updated] = await tx
        .update(tenderPeople)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(ownPerson(accountId, personId))
        .returning();
      if (updated && newCpf !== null) {
        await tx
          .delete(tenderSanctionChecks)
          .where(and(eq(tenderSanctionChecks.accountId, accountId), eq(tenderSanctionChecks.personId, personId)));
      }
      return updated;
    });
    if (!row) {
      throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
    }
    const documentCounts = await countDocumentsByPerson(db, accountId);
    return toView(row, documentCounts.get(row.id) ?? 0);
  });
}

/**
 * Apaga a pessoa e, junto, os documentos dela (a chave composta cuida da cascata) e os avisos desses documentos. Os arquivos
 * saem do R2 só depois: as chaves são colhidas antes de apagar as linhas (AGENT.md, "Arquivos Persistentes").
 */
export async function deletePerson(
  deps: { db: TendersDb; storage: ObjectStorage | null },
  accountId: number,
  personId: number,
): Promise<{ removedDocuments: number }> {
  await findOwnPerson(deps.db, accountId, personId);
  const files = await deps.db
    .select({ fileKey: tenderDocuments.fileKey })
    .from(tenderDocuments)
    .where(and(eq(tenderDocuments.accountId, accountId), eq(tenderDocuments.personId, personId)));
  await deps.db.delete(tenderPeople).where(ownPerson(accountId, personId));
  await removeDocumentFiles(
    deps.storage,
    files.map((file) => file.fileKey),
  );
  return { removedDocuments: files.length };
}
