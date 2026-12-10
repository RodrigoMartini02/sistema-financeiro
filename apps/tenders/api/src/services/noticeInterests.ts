import { and, DrizzleQueryError, eq, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { tenderNoticeInterests } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import type { SearchRequester } from './noticeSearch';
import { keywordComparisonKey, MAX_TERMS, normalizeTerms } from './searchText';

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

function normalizeInterestTerms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  return normalizeTerms(terms).filter((term) => {
    const key = keywordComparisonKey(term);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function readNoticeInterests(db: TendersDb, requester: SearchRequester) {
  const [row] = await db.select(fields).from(tenderNoticeInterests).where(ownInterests(requester)).catch(protectNoticeTerms);
  return row ? { ...row, terms: normalizeInterestTerms(row.terms) } : { terms: [], updatedAt: null };
}

export async function changeNoticeInterests(
  db: TendersDb,
  requester: SearchRequester,
  operation: 'add' | 'remove' | 'replace',
  terms: readonly string[],
) {
  const incoming = normalizeInterestTerms(terms);
  return db.transaction(async (tx) => {
    // A chave única serializa gravações concorrentes da primeira preferência.
    await tx.insert(tenderNoticeInterests).values({ accountId: requester.accountId, userId: requester.userId }).onConflictDoNothing();
    const own = ownInterests(requester);
    const [current] = await tx.select(fields).from(tenderNoticeInterests).where(own).for('update');
    if (!current) throw new Error('Preferência de Editais indisponível para alteração.');
    let next = incoming;
    if (operation === 'add') {
      next = normalizeInterestTerms([...current.terms, ...incoming]);
    } else if (operation === 'remove') {
      const removed = new Set(incoming.map(keywordComparisonKey));
      next = normalizeInterestTerms(current.terms).filter((term) => !removed.has(keywordComparisonKey(term)));
    }
    if (next.length > MAX_TERMS) {
      throw new RequestInputError(`Você pode cadastrar até ${MAX_TERMS} palavras-chave.`);
    }
    if (next.length === current.terms.length && next.every((term, index) => term === current.terms[index])) return current;

    const [updated] = await tx.update(tenderNoticeInterests)
      .set({ terms: next, updatedAt: sql`greatest(clock_timestamp(), ${tenderNoticeInterests.updatedAt} + interval '1 millisecond')` })
      .where(own)
      .returning(fields);
    if (!updated) throw new Error('Preferência de Editais indisponível após a alteração.');
    return updated;
  }).catch(protectNoticeTerms);
}
