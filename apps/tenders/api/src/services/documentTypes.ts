import { randomBytes } from 'node:crypto';
import { and, asc, count, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { TendersDb } from '../collector/database';
import { tenderDocuments, tenderDocumentTypes as types } from '../db/schema';
import {
  DEFAULT_DOCUMENT_TYPES, DOCUMENT_GROUPS, DOCUMENT_PAGES, DOCUMENT_TYPE_CODE, SYSTEM_DOCUMENT_TYPES,
  type DocumentTypeDefinition,
} from '../domains';
import { RequestInputError } from '../utils/requestInput';

// Tipos de documento da conta (migrations 0031 e 0035). A conta vem da sessão; nunca do pedido. Os tipos padrão do sistema
// são linhas da própria conta com `sistema = true`: a conta não os edita nem arquiva.

export const MAX_DOCUMENT_TYPES_PER_ACCOUNT = 300;

const columns = {
  id: types.id,
  name: types.name,
  page: types.page,
  group: types.group,
  system: types.system,
  archivedAt: types.archivedAt,
};

type TypeRow = Omit<DocumentTypeDefinition, 'archived'> & { archivedAt: string | null };

function toDefinition({ archivedAt, ...row }: TypeRow): DocumentTypeDefinition {
  return { id: row.id, name: row.name, page: row.page, group: row.group, system: row.system, archived: archivedAt !== null };
}

/**
 * Grava os tipos padrão do sistema e os exemplos. Os padrão voltam ao nome, página e grupo do sistema (e saem do arquivo);
 * os exemplos não mudam o que a conta já tem. O nome é único na conta: o tipo dela com o nome de um padrão é renomeado antes.
 */
export async function seedDocumentTypes(db: TendersDb, accountId: number): Promise<void> {
  await db.update(types).set({ name: sql`left(${types.name}, 106) || ' — da conta'`, updatedAt: sql`now()` })
    .where(and(eq(types.accountId, accountId), or(...SYSTEM_DOCUMENT_TYPES.map(({ id, name }) =>
      and(ne(types.id, id), sql`lower(${types.name}) = lower(${name})`)))));
  await db.insert(types).values(SYSTEM_DOCUMENT_TYPES.map(({ archived: _archived, ...type }) => ({ ...type, accountId })))
    .onConflictDoUpdate({
      target: [types.accountId, types.id],
      set: { name: sql`excluded.nome`, page: sql`excluded.pagina`, group: sql`excluded.grupo`, system: true, archivedAt: null },
    });
  await db.insert(types).values(DEFAULT_DOCUMENT_TYPES.map(({ archived: _archived, ...type }) => ({ ...type, accountId })))
    .onConflictDoNothing();
}

/**
 * Todos os tipos da conta, arquivados inclusive (documentos antigos continuam apontando para eles), em ordem de nome. Conta
 * sem os tipos padrão (conta nova) recebe os padrão e os exemplos.
 */
export async function listDocumentTypes(db: TendersDb, accountId: number): Promise<DocumentTypeDefinition[]> {
  const read = () => db.select(columns).from(types).where(eq(types.accountId, accountId)).orderBy(asc(types.name), asc(types.id));
  let rows = await read();
  if (rows.filter((row) => row.system).length < SYSTEM_DOCUMENT_TYPES.length) {
    await seedDocumentTypes(db, accountId);
    rows = await read();
  }
  return rows.map(toDefinition);
}

const typeInput = z.object({
  name: z.string().trim().min(1).max(120),
  page: z.enum(DOCUMENT_PAGES),
  group: z.enum(DOCUMENT_GROUPS).default('EMPRESA'),
}).strict();
export type DocumentTypeInput = z.infer<typeof typeInput>;

export function readDocumentTypeInput(body: unknown): DocumentTypeInput {
  const parsed = typeInput.safeParse(body);
  if (!parsed.success) throw new RequestInputError('Confira o nome, a página e o grupo do tipo de documento.');
  const input = parsed.data;
  if (input.page !== 'habilitacao' && input.group !== 'EMPRESA') {
    throw new RequestInputError('O grupo só vale para documentos de habilitação.');
  }
  return input;
}

const SYSTEM_TYPE_MESSAGE = 'Tipo padrão do sistema não pode ser alterado.';

function newCode() {
  return 'T' + randomBytes(8).toString('hex').toUpperCase().slice(0, 12);
}

function duplicateName(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } }).cause ?? (error as { code?: string; constraint?: string });
  return cause?.code === '23505' && cause.constraint === 'ux_tipo_documento_nome';
}

const DUPLICATE_MESSAGE = 'Já existe um tipo com esse nome. Use o existente ou escolha outro nome.';

export async function createDocumentType(db: TendersDb, accountId: number, body: unknown): Promise<DocumentTypeDefinition> {
  const input = readDocumentTypeInput(body);
  const [total] = await db.select({ total: count() }).from(types).where(eq(types.accountId, accountId));
  if ((total?.total ?? 0) >= MAX_DOCUMENT_TYPES_PER_ACCOUNT) {
    throw new RequestInputError(`Esta conta já tem ${MAX_DOCUMENT_TYPES_PER_ACCOUNT} tipos de documento.`);
  }
  try {
    const [row] = await db.insert(types).values({ ...input, accountId, id: newCode() }).returning(columns);
    if (!row) throw new RequestInputError('Não foi possível criar o tipo.', 409);
    return toDefinition(row);
  } catch (error) {
    if (duplicateName(error)) throw new RequestInputError(DUPLICATE_MESSAGE, 409);
    throw error;
  }
}

export async function updateDocumentType(
  db: TendersDb, accountId: number, id: string, body: unknown,
): Promise<DocumentTypeDefinition> {
  if (!DOCUMENT_TYPE_CODE.test(id)) throw new RequestInputError('Tipo de documento não encontrado.', 404);
  const input = readDocumentTypeInput(body);
  return db.transaction(async (tx) => {
    const [current] = await tx.select(columns).from(types).where(and(eq(types.accountId, accountId), eq(types.id, id)))
      .for('update');
    if (!current) throw new RequestInputError('Tipo de documento não encontrado.', 404);
    if (current.system) throw new RequestInputError(SYSTEM_TYPE_MESSAGE, 409);
    // Tipo com documentos não muda entre empresa e pessoa: a pessoa do documento já gravado segue.
    if ((current.group === 'PESSOAIS') !== (input.group === 'PESSOAIS')) {
      const [used] = await tx.select({ id: tenderDocuments.id }).from(tenderDocuments)
        .where(and(eq(tenderDocuments.accountId, accountId), eq(tenderDocuments.type, id))).limit(1);
      if (used) throw new RequestInputError('Este tipo já tem documentos. Crie outro tipo para mudar entre empresa e pessoa.', 409);
    }
    // A página decide a assinatura e a aba dos documentos já gravados: com documentos, só pode mudar entre páginas que não
    // assinam, para não deixar assinatura confirmada fora de Declarações.
    if (current.page !== input.page && (current.page === 'declaracoes' || input.page === 'declaracoes')) {
      const [used] = await tx.select({ id: tenderDocuments.id }).from(tenderDocuments)
        .where(and(eq(tenderDocuments.accountId, accountId), eq(tenderDocuments.type, id))).limit(1);
      if (used) throw new RequestInputError('Este tipo já tem documentos. Crie outro tipo para a nova página.', 409);
    }
    try {
      const [row] = await tx.update(types).set({ ...input, updatedAt: sql`now()` })
        .where(and(eq(types.accountId, accountId), eq(types.id, id))).returning(columns);
      return toDefinition(row!);
    } catch (error) {
      if (duplicateName(error)) throw new RequestInputError(DUPLICATE_MESSAGE, 409);
      throw error;
    }
  });
}

/** Arquivar não apaga: os documentos e modelos que usam o tipo continuam abrindo. */
export async function archiveDocumentType(db: TendersDb, accountId: number, id: string, archived: boolean) {
  if (!DOCUMENT_TYPE_CODE.test(id)) throw new RequestInputError('Tipo de documento não encontrado.', 404);
  const [current] = await db.select({ system: types.system }).from(types)
    .where(and(eq(types.accountId, accountId), eq(types.id, id)));
  if (!current) throw new RequestInputError('Tipo de documento não encontrado.', 404);
  if (current.system) throw new RequestInputError(SYSTEM_TYPE_MESSAGE, 409);
  if (archived) {
    const [active] = await db.select({ total: count() }).from(types)
      .where(and(eq(types.accountId, accountId), isNull(types.archivedAt), ne(types.id, id)));
    if (!active?.total) throw new RequestInputError('Mantenha pelo menos um tipo ativo.', 409);
  }
  const [row] = await db.update(types).set({ archivedAt: archived ? sql`now()` : null, updatedAt: sql`now()` })
    .where(and(eq(types.accountId, accountId), eq(types.id, id), eq(types.system, false))).returning(columns);
  if (!row) throw new RequestInputError('Tipo de documento não encontrado.', 404);
  return toDefinition(row);
}

/** O tipo ativo da conta; código desconhecido ou arquivado, erro de entrada. */
export function requireActiveType(
  catalog: readonly DocumentTypeDefinition[], id: string | null | undefined, message = 'Confira o tipo do documento.',
): DocumentTypeDefinition {
  const type = id ? catalog.find((entry) => entry.id === id) : undefined;
  if (!type || type.archived) throw new RequestInputError(message);
  return type;
}
