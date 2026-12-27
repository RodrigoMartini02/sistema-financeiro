import { DrizzleQueryError, eq } from 'drizzle-orm';
import { tenderCollectionSourceStates } from '../db/schema';
import type { CollectionSourcePauseOrigin } from '../domains';
import type { TendersDb } from './database';

// Estado de cada fonte da fila para o supervisor (plano .plans/supervisor-com-autocorrecao.md, migration 0042): quem
// pausou e quando, a tarefa de teste (canário) que decide se a fonte voltou e quando ela foi retomada. Só a pausa do
// supervisor volta sozinha; a manual (`queue pause`) espera o `queue resume`.

export type CollectionSourceState = typeof tenderCollectionSourceStates.$inferSelect;

const UNDEFINED_TABLE = '42P01';

/** O erro é de tabela inexistente (a migration ainda não foi aplicada)? */
export function isUndefinedTableError(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return Boolean(cause && typeof cause === 'object' && 'code' in cause && cause.code === UNDEFINED_TABLE);
}

/** Estado de todas as fontes; `null` quando a tabela ainda não existe (migration 0042 pendente). */
export async function readCollectionSourceStates(db: TendersDb): Promise<Map<string, CollectionSourceState> | null> {
  try {
    const rows = await db.select().from(tenderCollectionSourceStates);
    return new Map(rows.map((row) => [row.source, row]));
  } catch (error) {
    if (isUndefinedTableError(error)) return null;
    throw error;
  }
}

/** Grava a pausa da fonte, com o primeiro teste marcado (só a pausa do supervisor tem teste). */
export async function recordCollectionSourcePause(
  db: TendersDb,
  source: string,
  pause: { origin: CollectionSourcePauseOrigin; pausedAt: string; nextCanaryAt: string | null },
  now: Date,
): Promise<void> {
  const values = {
    pauseOrigin: pause.origin,
    pausedAt: pause.pausedAt,
    canaryJobId: null,
    canaryAttempts: null,
    canaryFailures: 0,
    nextCanaryAt: pause.nextCanaryAt,
    updatedAt: now.toISOString(),
  };
  await db
    .insert(tenderCollectionSourceStates)
    .values({ source, ...values })
    .onConflictDoUpdate({ target: tenderCollectionSourceStates.source, set: values });
}

/** A fonte voltou: limpa a pausa e o canário e guarda quando foi retomada. */
export async function recordCollectionSourceResumed(db: TendersDb, source: string, now: Date): Promise<void> {
  const values = {
    pauseOrigin: null,
    pausedAt: null,
    resumedAt: now.toISOString(),
    canaryJobId: null,
    canaryAttempts: null,
    canaryFailures: 0,
    nextCanaryAt: null,
    updatedAt: now.toISOString(),
  };
  await db
    .insert(tenderCollectionSourceStates)
    .values({ source, ...values })
    .onConflictDoUpdate({ target: tenderCollectionSourceStates.source, set: values });
}

/** O canário saiu: a tarefa e as tentativas dela nesse momento (gastar uma tentativa é falhar o teste). */
export async function recordCanaryReleased(
  db: TendersDb,
  source: string,
  canary: { jobId: number; attempts: number },
  now: Date,
): Promise<void> {
  await db
    .update(tenderCollectionSourceStates)
    .set({ canaryJobId: canary.jobId, canaryAttempts: canary.attempts, nextCanaryAt: null, updatedAt: now.toISOString() })
    .where(eq(tenderCollectionSourceStates.source, source));
}

/** O canário falhou (ou sumiu): limpa a tarefa, conta a falha e marca o próximo teste. */
export async function recordCanaryEnded(
  db: TendersDb,
  source: string,
  next: { failures: number; nextCanaryAt: string },
  now: Date,
): Promise<void> {
  await db
    .update(tenderCollectionSourceStates)
    .set({
      canaryJobId: null,
      canaryAttempts: null,
      canaryFailures: next.failures,
      nextCanaryAt: next.nextCanaryAt,
      updatedAt: now.toISOString(),
    })
    .where(eq(tenderCollectionSourceStates.source, source));
}
