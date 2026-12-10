import { and, DrizzleQueryError, eq, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { tenderNoticeInterests } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import type { SearchRequester } from './noticeSearch';
import { MAX_TERMS, normalizeTerms } from './searchText';

const fields = { terms: tenderNoticeInterests.terms, updatedAt: tenderNoticeInterests.updatedAt };

/** Erros do Drizzle incluem parâmetros da consulta, que aqui podem conter termos pessoais. */
export function protectNoticeTerms(error: unknown): never {
  if (error instanceof DrizzleQueryError) {
    const cause = error.cause;
    const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
    const sqlState = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? ` (${code})` : '';
    throw new Error(`Falha na consulta de palavras-chave${sqlState}`);
  }
  throw error;
}

function ownInterests({ accountId, userId }: SearchRequester) {
  return and(eq(tenderNoticeInterests.accountId, accountId), eq(tenderNoticeInterests.userId, userId));
}

export async function readNoticeInterests(db: TendersDb, requester: SearchRequester) {
  const [row] = await db.select(fields).from(tenderNoticeInterests).where(ownInterests(requester));
  return row ?? { terms: [], updatedAt: null };
}

export async function changeNoticeInterests(
  db: TendersDb,
  requester: SearchRequester,
  operation: 'add' | 'remove',
  terms: readonly string[],
) {
  const incoming = normalizeTerms(terms);
  return db.transaction(async (tx) => {
    // A chave única também serializa duas inclusões na primeira visita do usuário.
    await tx.insert(tenderNoticeInterests).values({ accountId: requester.accountId, userId: requester.userId }).onConflictDoNothing();
    const own = ownInterests(requester);
    const [current] = await tx.select(fields).from(tenderNoticeInterests).where(own).for('update');
    if (!current) throw new Error('Preferência de Editais indisponível para alteração.');
    const remove = new Set(incoming.map((term) => term.toLocaleLowerCase('pt-BR')));
    const next = operation === 'add'
      ? normalizeTerms([...current.terms, ...incoming])
      : current.terms.filter((term) => !remove.has(term.toLocaleLowerCase('pt-BR')));
    if (next.length > MAX_TERMS) {
      throw new RequestInputError(`Você pode cadastrar até ${MAX_TERMS} palavras-chave.`);
    }
    if (next.length === current.terms.length) return current;

    const [updated] = await tx.update(tenderNoticeInterests)
      .set({ terms: next, updatedAt: sql`clock_timestamp()` })
      .where(own)
      .returning(fields);
    if (!updated) throw new Error('Preferência de Editais indisponível após a alteração.');
    return updated;
  }).catch(protectNoticeTerms);
}
