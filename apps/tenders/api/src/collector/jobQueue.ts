import { and, asc, count, eq, inArray, lt, lte, min, notInArray, sql } from 'drizzle-orm';
import { tenderCollectionJobs, type CollectionJobSlice } from '../db/schema';
import type { CollectionJobKind, CollectionJobState } from '../domains';
import type { TendersDb } from './database';

// Fila única da coleta (coleta_tarefa). Cada tarefa é um recorte de uma fonte
// (um dia do PNCP, um mês de diários de uma UF, um ano de um TCE). O executor
// reserva a próxima com FOR UPDATE SKIP LOCKED, marca o batimento enquanto
// trabalha e fecha como concluída ou falha; uma falha volta à fila com espera
// crescente até esgotar as tentativas. O supervisor devolve à fila as tarefas
// sem batimento recente.

export type CollectionJob = typeof tenderCollectionJobs.$inferSelect;

/** Menor número sai primeiro: PNCP do dia, depois diários recentes, fontes municipais e o histórico. */
export const COLLECTION_JOB_PRIORITY = {
  pncpDaily: 0,
  /** Contratos do PNCP: logo depois dos editais (mesma fonte, uma tarefa por vez). */
  pncpContracts: 10,
  recentDiaries: 100,
  /** Acervo antigo dos diários: depois dos recentes, antes das fontes municipais (que esperam o PNCP). */
  diaryBacklog: 200,
  municipalSources: 300,
  history: 500,
} as const;

const RESERVABLE_STATES: CollectionJobState[] = ['PENDENTE', 'AGUARDANDO'];
/** Tarefas que ainda vão ler a fonte: livres, esperando a próxima tentativa ou rodando agora. */
const OPEN_STATES: CollectionJobState[] = [...RESERVABLE_STATES, 'EXECUTANDO'];
const SLICE_ORDER: Array<keyof CollectionJobSlice> = ['state', 'year', 'month', 'day', 'municipality', 'agency'];
const MAX_KEY_LENGTH = 200;
const FIRST_RETRY_MS = 5 * 60_000;
const MAX_RETRY_MS = 6 * 60 * 60_000;
const MAX_ERROR_LENGTH = 2_000;
/** Tarefa adiada (trava ocupada, falta de recursos): volta à fila nesse prazo, sem gastar tentativa. */
export const DEFERRAL_DELAY_MS = 15 * 60_000;

export interface NewCollectionJob {
  kind: CollectionJobKind;
  source: string;
  slice?: CollectionJobSlice;
  priority: number;
  maxAttempts?: number;
  /** Sem ela, a tarefa pode sair já. */
  notBefore?: Date;
  details?: Record<string, unknown>;
}

/** Chave estável do recorte: a mesma tarefa enfileirada duas vezes vira uma só. */
export function collectionJobKey(kind: CollectionJobKind, source: string, slice: CollectionJobSlice = {}): string {
  const parts = SLICE_ORDER.flatMap((field) => slice[field] === undefined ? [] : [`${field}=${slice[field]}`]);
  const key = [kind, source, ...parts].join(':');
  if (!source.trim() || key.length > MAX_KEY_LENGTH) {
    throw new Error(`Chave de tarefa inválida: ${key.slice(0, 80)}`);
  }
  return key;
}

/** Espera antes da próxima tentativa: 5 min, 10, 20... até 6 h. */
export function retryDelayMs(attempts: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1), MAX_RETRY_MS);
}

export interface FailureOutcome {
  state: Extract<CollectionJobState, 'AGUARDANDO' | 'FALHOU'>;
  nextAttemptAt: Date | null;
}

/** Volta à fila enquanto houver tentativas e a falha for passageira; senão fica como falhou. */
export function failureOutcome(job: Pick<CollectionJob, 'attempts' | 'maxAttempts'>, retryable: boolean, now: Date): FailureOutcome {
  if (retryable && job.attempts < job.maxAttempts) {
    return { state: 'AGUARDANDO', nextAttemptAt: new Date(now.getTime() + retryDelayMs(job.attempts)) };
  }
  return { state: 'FALHOU', nextAttemptAt: null };
}

const errorText = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);

/** Enfileira as tarefas cuja chave ainda não existe; devolve quantas entraram. */
export async function enqueueCollectionJobs(db: TendersDb, jobs: readonly NewCollectionJob[]): Promise<number> {
  if (jobs.length === 0) {
    return 0;
  }
  const inserted = await db
    .insert(tenderCollectionJobs)
    .values(jobs.map((job) => ({
      key: collectionJobKey(job.kind, job.source, job.slice),
      kind: job.kind,
      source: job.source,
      slice: job.slice ?? {},
      priority: job.priority,
      ...(job.maxAttempts === undefined ? {} : { maxAttempts: job.maxAttempts }),
      ...(job.notBefore === undefined ? {} : { nextAttemptAt: job.notBefore.toISOString() }),
      details: job.details ?? {},
    })))
    .onConflictDoNothing({ target: tenderCollectionJobs.key })
    .returning({ id: tenderCollectionJobs.id });
  return inserted.length;
}

export type OpenCollectionJob = Pick<CollectionJob, 'key' | 'kind' | 'source' | 'slice'>;

/** Tarefas abertas de um tipo (o plano não enfileira outra rodada da mesma janela enquanto uma delas existir). */
export async function openCollectionJobs(db: TendersDb, kind: CollectionJobKind): Promise<OpenCollectionJob[]> {
  return db
    .select({
      key: tenderCollectionJobs.key,
      kind: tenderCollectionJobs.kind,
      source: tenderCollectionJobs.source,
      slice: tenderCollectionJobs.slice,
    })
    .from(tenderCollectionJobs)
    .where(and(eq(tenderCollectionJobs.kind, kind), inArray(tenderCollectionJobs.state, OPEN_STATES)));
}

export interface ReserveOptions {
  worker: string;
  now: Date;
  /** Fontes que já estão no limite de execuções simultâneas. */
  busySources?: readonly string[];
  kinds?: readonly CollectionJobKind[];
}

/** O que a reserva grava na tarefa. */
function reservation(now: string, worker: string) {
  return {
    state: 'EXECUTANDO' as const,
    attempts: sql`${tenderCollectionJobs.attempts} + 1`,
    startedAt: now,
    heartbeatAt: now,
    finishedAt: null,
    worker,
    error: null,
    updatedAt: now,
  };
}

export interface ReserveBatchOptions {
  worker: string;
  now: Date;
  kind: CollectionJobKind;
  source: string;
  limit: number;
}

/**
 * Companheiras de um lote: até `limit` tarefas livres e vencidas do mesmo tipo e da mesma fonte, na ordem da fila.
 * Outra reserva simultânea pula as linhas travadas.
 */
export async function reserveCollectionJobs(db: TendersDb, options: ReserveBatchOptions): Promise<CollectionJob[]> {
  if (options.limit < 1) return [];
  const now = options.now.toISOString();
  const candidates = db
    .select({ id: tenderCollectionJobs.id })
    .from(tenderCollectionJobs)
    .where(and(
      inArray(tenderCollectionJobs.state, RESERVABLE_STATES),
      lte(tenderCollectionJobs.nextAttemptAt, now),
      eq(tenderCollectionJobs.kind, options.kind),
      eq(tenderCollectionJobs.source, options.source),
    ))
    .orderBy(asc(tenderCollectionJobs.priority), asc(tenderCollectionJobs.nextAttemptAt), asc(tenderCollectionJobs.id))
    .limit(options.limit)
    .for('update', { skipLocked: true });
  const jobs = await db
    .update(tenderCollectionJobs)
    .set(reservation(now, options.worker))
    .where(inArray(tenderCollectionJobs.id, candidates))
    .returning();
  return jobs.sort((left, right) => left.id - right.id);
}

/** Reserva a próxima tarefa livre: outra reserva simultânea pula a linha travada em vez de esperar. */
export async function reserveCollectionJob(db: TendersDb, options: ReserveOptions): Promise<CollectionJob | null> {
  const now = options.now.toISOString();
  const candidate = db
    .select({ id: tenderCollectionJobs.id })
    .from(tenderCollectionJobs)
    .where(and(
      inArray(tenderCollectionJobs.state, RESERVABLE_STATES),
      lte(tenderCollectionJobs.nextAttemptAt, now),
      options.busySources?.length ? notInArray(tenderCollectionJobs.source, [...options.busySources]) : undefined,
      options.kinds?.length ? inArray(tenderCollectionJobs.kind, [...options.kinds]) : undefined,
    ))
    .orderBy(asc(tenderCollectionJobs.priority), asc(tenderCollectionJobs.nextAttemptAt), asc(tenderCollectionJobs.id))
    .limit(1)
    .for('update', { skipLocked: true });
  const [job] = await db
    .update(tenderCollectionJobs)
    .set(reservation(now, options.worker))
    .where(inArray(tenderCollectionJobs.id, candidate))
    .returning();
  return job ?? null;
}

const ownedRunning = (id: number, worker: string) => and(
  eq(tenderCollectionJobs.id, id),
  eq(tenderCollectionJobs.state, 'EXECUTANDO'),
  eq(tenderCollectionJobs.worker, worker),
);

/**
 * Batimento do executor. Falso quando a tarefa já não é dele (o supervisor a
 * devolveu à fila): o executor deve parar sem gravar o resultado.
 */
export async function heartbeatCollectionJob(
  db: TendersDb,
  job: Pick<CollectionJob, 'id' | 'worker'>,
  now: Date,
  details?: Record<string, unknown>,
): Promise<boolean> {
  const updated = await db
    .update(tenderCollectionJobs)
    .set({
      heartbeatAt: now.toISOString(),
      updatedAt: now.toISOString(),
      ...(details ? { details: sql`${tenderCollectionJobs.details} || ${JSON.stringify(details)}::jsonb` } : {}),
    })
    .where(ownedRunning(job.id, job.worker ?? ''))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length > 0;
}

export async function completeCollectionJob(
  db: TendersDb,
  job: Pick<CollectionJob, 'id' | 'worker'>,
  now: Date,
  result: { runId?: number | null; details?: Record<string, unknown> } = {},
): Promise<boolean> {
  const updated = await db
    .update(tenderCollectionJobs)
    .set({
      state: 'CONCLUIDA',
      finishedAt: now.toISOString(),
      updatedAt: now.toISOString(),
      error: null,
      ...(result.runId === undefined ? {} : { runId: result.runId }),
      ...(result.details ? { details: sql`${tenderCollectionJobs.details} || ${JSON.stringify(result.details)}::jsonb` } : {}),
    })
    .where(ownedRunning(job.id, job.worker ?? ''))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length > 0;
}

/** Registra a falha: volta à fila com espera ou fica como falhou (ver failureOutcome). */
export async function failCollectionJob(
  db: TendersDb,
  job: Pick<CollectionJob, 'id' | 'worker' | 'attempts' | 'maxAttempts'>,
  now: Date,
  error: unknown,
  options: { retryable: boolean; runId?: number | null },
): Promise<FailureOutcome | null> {
  const outcome = failureOutcome(job, options.retryable, now);
  const updated = await db
    .update(tenderCollectionJobs)
    .set({
      state: outcome.state,
      error: errorText(error),
      updatedAt: now.toISOString(),
      ...(outcome.nextAttemptAt ? { nextAttemptAt: outcome.nextAttemptAt.toISOString() } : { finishedAt: now.toISOString() }),
      ...(options.runId === undefined ? {} : { runId: options.runId }),
    })
    .where(ownedRunning(job.id, job.worker ?? ''))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length > 0 ? outcome : null;
}

export interface DeferralOutcome {
  state: Extract<CollectionJobState, 'AGUARDANDO'>;
  nextAttemptAt: Date;
  /** A reserva somou uma tentativa; o adiamento a devolve. */
  attempts: number;
}

/** Adiamento: a tarefa não falhou, só não pôde trabalhar agora; volta à fila e não gasta tentativa. */
export function deferralOutcome(job: Pick<CollectionJob, 'attempts'>, now: Date, delayMs: number = DEFERRAL_DELAY_MS): DeferralOutcome {
  return { state: 'AGUARDANDO', nextAttemptAt: new Date(now.getTime() + delayMs), attempts: Math.max(0, job.attempts - 1) };
}

/** Registra o adiamento com o motivo em erro; nulo quando a tarefa já não é deste executor. */
export async function deferCollectionJob(
  db: TendersDb,
  job: Pick<CollectionJob, 'id' | 'worker' | 'attempts'>,
  now: Date,
  reason: unknown,
  delayMs: number = DEFERRAL_DELAY_MS,
): Promise<DeferralOutcome | null> {
  const outcome = deferralOutcome(job, now, delayMs);
  const updated = await db
    .update(tenderCollectionJobs)
    .set({
      state: outcome.state,
      attempts: outcome.attempts,
      nextAttemptAt: outcome.nextAttemptAt.toISOString(),
      error: errorText(reason),
      updatedAt: now.toISOString(),
    })
    .where(ownedRunning(job.id, job.worker ?? ''))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length > 0 ? outcome : null;
}

export interface StalledJob {
  id: number;
  key: string;
  source: string;
  worker: string | null;
  heartbeatAt: string | null;
  state: CollectionJobState;
}

/**
 * Devolve à fila as tarefas em execução sem batimento desde `staleAfterMs`
 * (executor morto ou travado). Esgotadas as tentativas, ficam como falhou.
 */
export async function releaseStalledCollectionJobs(db: TendersDb, now: Date, staleAfterMs: number): Promise<StalledJob[]> {
  const cutoff = new Date(now.getTime() - staleAfterMs).toISOString();
  return db
    .update(tenderCollectionJobs)
    .set({
      state: sql`CASE WHEN ${tenderCollectionJobs.attempts} < ${tenderCollectionJobs.maxAttempts} THEN 'AGUARDANDO' ELSE 'FALHOU' END`,
      error: sql`'Sem batimento desde ' || ${tenderCollectionJobs.heartbeatAt}::text`,
      nextAttemptAt: now.toISOString(),
      updatedAt: now.toISOString(),
    })
    .where(and(eq(tenderCollectionJobs.state, 'EXECUTANDO'), lt(tenderCollectionJobs.heartbeatAt, cutoff)))
    .returning({
      id: tenderCollectionJobs.id,
      key: tenderCollectionJobs.key,
      source: tenderCollectionJobs.source,
      worker: tenderCollectionJobs.worker,
      heartbeatAt: tenderCollectionJobs.heartbeatAt,
      state: tenderCollectionJobs.state,
    });
}

/** Pausa (ou retoma) as tarefas ainda não iniciadas de uma fonte; devolve quantas mudaram. */
export async function setCollectionSourcePaused(db: TendersDb, source: string, paused: boolean, now: Date): Promise<number> {
  const updated = await db
    .update(tenderCollectionJobs)
    .set({ state: paused ? 'PAUSADA' : 'PENDENTE', updatedAt: now.toISOString() })
    .where(and(
      eq(tenderCollectionJobs.source, source),
      paused ? inArray(tenderCollectionJobs.state, RESERVABLE_STATES) : eq(tenderCollectionJobs.state, 'PAUSADA'),
    ))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length;
}

/**
 * Fonte fora do ar: as tarefas ainda não iniciadas dela só saem a partir de `until` (as que já esperam mais
 * ficam como estão). Não gasta tentativa e vale entre rodadas; devolve quantas mudaram.
 */
export async function deferCollectionSource(db: TendersDb, source: string, until: Date, now: Date): Promise<number> {
  const updated = await db
    .update(tenderCollectionJobs)
    .set({ nextAttemptAt: until.toISOString(), updatedAt: now.toISOString() })
    .where(and(
      eq(tenderCollectionJobs.source, source),
      inArray(tenderCollectionJobs.state, RESERVABLE_STATES),
      lt(tenderCollectionJobs.nextAttemptAt, until.toISOString()),
    ))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length;
}

/** Recoloca na fila uma tarefa que falhou, com as tentativas zeradas. */
export async function retryFailedCollectionJob(db: TendersDb, id: number, now: Date): Promise<boolean> {
  const updated = await db
    .update(tenderCollectionJobs)
    .set({ state: 'PENDENTE', attempts: 0, nextAttemptAt: now.toISOString(), finishedAt: null, updatedAt: now.toISOString() })
    .where(and(eq(tenderCollectionJobs.id, id), eq(tenderCollectionJobs.state, 'FALHOU')))
    .returning({ id: tenderCollectionJobs.id });
  return updated.length > 0;
}

export interface RunningJobs {
  source: string;
  kind: CollectionJobKind;
  running: number;
}

/** Execuções em andamento por fonte e tipo, para os limites do executor. */
export async function runningCollectionJobs(db: TendersDb): Promise<RunningJobs[]> {
  return db
    .select({ source: tenderCollectionJobs.source, kind: tenderCollectionJobs.kind, running: count() })
    .from(tenderCollectionJobs)
    .where(eq(tenderCollectionJobs.state, 'EXECUTANDO'))
    .groupBy(tenderCollectionJobs.source, tenderCollectionJobs.kind);
}

/** Quando vence a próxima tarefa reservável dos tipos dados (nulo: nenhuma na fila). */
export async function nextDueCollectionJobAt(db: TendersDb, kinds: readonly CollectionJobKind[]): Promise<Date | null> {
  if (kinds.length === 0) return null;
  const [row] = await db
    .select({ nextAt: min(tenderCollectionJobs.nextAttemptAt) })
    .from(tenderCollectionJobs)
    .where(and(inArray(tenderCollectionJobs.state, RESERVABLE_STATES), inArray(tenderCollectionJobs.kind, [...kinds])));
  return row?.nextAt ? new Date(row.nextAt) : null;
}

/** Tarefas reserváveis já vencidas: a fila tem o que fazer agora. Fonte pausada não conta (fica em PAUSADA). */
export async function countDueCollectionJobs(db: TendersDb, now: Date): Promise<number> {
  const [row] = await db
    .select({ jobs: count() })
    .from(tenderCollectionJobs)
    .where(and(inArray(tenderCollectionJobs.state, RESERVABLE_STATES), lte(tenderCollectionJobs.nextAttemptAt, now.toISOString())));
  return Number(row?.jobs ?? 0);
}

/** Se já existe tarefa com essa chave, em qualquer estado. */
export async function collectionJobExists(db: TendersDb, key: string): Promise<boolean> {
  const [row] = await db
    .select({ id: tenderCollectionJobs.id })
    .from(tenderCollectionJobs)
    .where(eq(tenderCollectionJobs.key, key))
    .limit(1);
  return row !== undefined;
}

export interface QueueSummaryRow {
  source: string;
  state: CollectionJobState;
  jobs: number;
  oldestNextAttemptAt: string | null;
}

/** Retrato da fila por fonte e estado (supervisor e painel). */
export async function collectionQueueSummary(db: TendersDb): Promise<QueueSummaryRow[]> {
  return db
    .select({
      source: tenderCollectionJobs.source,
      state: tenderCollectionJobs.state,
      jobs: count(),
      oldestNextAttemptAt: min(tenderCollectionJobs.nextAttemptAt),
    })
    .from(tenderCollectionJobs)
    .groupBy(tenderCollectionJobs.source, tenderCollectionJobs.state)
    .orderBy(asc(tenderCollectionJobs.source), asc(tenderCollectionJobs.state));
}
