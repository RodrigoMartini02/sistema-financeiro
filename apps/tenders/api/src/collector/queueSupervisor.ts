import { and, DrizzleQueryError, eq, gte, max, min, sql } from 'drizzle-orm';
import { tenderCollectionJobs } from '../db/schema';
import type { TendersDb } from './database';
import type { CollectionJobKind } from '../domains';
import { PNCP_COVERAGE_SOURCE } from './coverageMap';
import { brasiliaDate } from './dates';
import { collectionJobExists, collectionJobKey, countDueCollectionJobs, releaseStalledCollectionJobs, setCollectionSourcePaused } from './jobQueue';

// Supervisor da fila: roda a cada poucos minutos, separado do executor. Devolve
// à fila o que travou (sem batimento), pausa a fonte que só falha (portal fora
// do ar ou bloqueando) e aponta o PNCP atrasado (editais e contratos, cada um no seu tipo de tarefa). O que ele encontra vai para o
// aviso do painel de administração (/collection/alert) e para a notificação do
// Windows (scripts/supervise-collection-queue.ps1).

export const QUEUE_SUPERVISION = {
  /** Sem batimento por mais que isso, a tarefa é considerada travada. */
  stalledAfterMs: 30 * 60_000,
  /** Janela das falhas repetidas. */
  failureWindowMs: 24 * 60 * 60_000,
  /** Falhas definitivas na janela, sem nenhuma conclusão, que pausam a fonte. */
  failuresToPause: 5,
  /** Sem tarefa do PNCP (editais ou contratos) concluída nesse tempo, aquela parte está atrasada. */
  pncpLateAfterMs: 36 * 60 * 60_000,
} as const;

export type QueueProblem =
  | { type: 'stalled'; jobs: number; sources: string[] }
  | { type: 'source-paused'; source: string; failures: number; lastError: string | null }
  | { type: 'source-failing'; source: string; failures: number; lastError: string | null }
  | { type: 'pncp-late'; kind: PncpJobKind; lastCompletedAt: string | null; firstQueuedAt: string | null };

/** As duas partes da rotina do PNCP; cada uma tem seu próprio prazo de atraso. */
export const PNCP_JOB_KINDS = ['PNCP_DIARIA', 'PNCP_CONTRATOS'] as const satisfies readonly CollectionJobKind[];
export type PncpJobKind = (typeof PNCP_JOB_KINDS)[number];

export interface SourceHealth {
  source: string;
  failed: number;
  completed: number;
  lastError: string | null;
}

/** Fontes que só falharam na janela: pausar (a fila para de insistir) ou só avisar. */
export function failingSources(health: readonly SourceHealth[], failuresToPause: number): SourceHealth[] {
  return health.filter((row) => row.failed >= failuresToPause && row.completed === 0);
}

/**
 * O prazo conta da última conclusão do PNCP; antes da primeira, da primeira tarefa do PNCP na fila
 * (a fila recém-ativada ainda não teve tempo de concluir). Sem nenhuma das duas, não há atraso.
 */
export function pncpIsLate(lastCompletedAt: string | null, firstQueuedAt: string | null, now: Date, lateAfterMs: number): boolean {
  const reference = lastCompletedAt ?? firstQueuedAt;
  return reference !== null && now.getTime() - new Date(reference).getTime() > lateAfterMs;
}

async function sourceHealth(db: TendersDb, since: string): Promise<SourceHealth[]> {
  return db
    .select({
      source: tenderCollectionJobs.source,
      failed: sql<number>`count(*) FILTER (WHERE ${tenderCollectionJobs.state} = 'FALHOU')::int`,
      completed: sql<number>`count(*) FILTER (WHERE ${tenderCollectionJobs.state} = 'CONCLUIDA')::int`,
      lastError: sql<string | null>`(array_agg(${tenderCollectionJobs.error} ORDER BY ${tenderCollectionJobs.updatedAt} DESC)
        FILTER (WHERE ${tenderCollectionJobs.state} = 'FALHOU'))[1]`,
    })
    .from(tenderCollectionJobs)
    .where(gte(tenderCollectionJobs.updatedAt, since))
    .groupBy(tenderCollectionJobs.source);
}

async function lastPncpCompletion(db: TendersDb, kind: PncpJobKind): Promise<string | null> {
  const [row] = await db
    .select({ finishedAt: max(tenderCollectionJobs.finishedAt) })
    .from(tenderCollectionJobs)
    .where(and(
      eq(tenderCollectionJobs.kind, kind),
      eq(tenderCollectionJobs.source, PNCP_COVERAGE_SOURCE),
      eq(tenderCollectionJobs.state, 'CONCLUIDA'),
    ));
  return row?.finishedAt ?? null;
}

async function firstPncpQueuedAt(db: TendersDb, kind: PncpJobKind): Promise<string | null> {
  const [row] = await db
    .select({ createdAt: min(tenderCollectionJobs.createdAt) })
    .from(tenderCollectionJobs)
    .where(eq(tenderCollectionJobs.kind, kind));
  return row?.createdAt ?? null;
}

export interface SupervisionOptions {
  now: Date;
  /** Sem ela, só observa: não devolve tarefas nem pausa fontes (painel de administração). */
  repair: boolean;
  settings?: Partial<typeof QUEUE_SUPERVISION>;
}

/** Uma passada do supervisor; devolve os problemas encontrados (vazio quando está tudo bem). */
export async function superviseCollectionQueue(db: TendersDb, options: SupervisionOptions): Promise<QueueProblem[]> {
  const settings = { ...QUEUE_SUPERVISION, ...options.settings };
  const problems: QueueProblem[] = [];

  if (options.repair) {
    const stalled = await releaseStalledCollectionJobs(db, options.now, settings.stalledAfterMs);
    if (stalled.length > 0) problems.push({ type: 'stalled', jobs: stalled.length, sources: [...new Set(stalled.map((job) => job.source))].sort() });
  } else {
    const cutoff = new Date(options.now.getTime() - settings.stalledAfterMs).toISOString();
    const stalled = await db
      .select({ source: tenderCollectionJobs.source })
      .from(tenderCollectionJobs)
      .where(and(eq(tenderCollectionJobs.state, 'EXECUTANDO'), sql`${tenderCollectionJobs.heartbeatAt} < ${cutoff}`));
    if (stalled.length > 0) problems.push({ type: 'stalled', jobs: stalled.length, sources: [...new Set(stalled.map((row) => row.source))].sort() });
  }

  const since = new Date(options.now.getTime() - settings.failureWindowMs).toISOString();
  for (const failing of failingSources(await sourceHealth(db, since), settings.failuresToPause)) {
    const paused = options.repair && await setCollectionSourcePaused(db, failing.source, true, options.now) > 0;
    problems.push({ type: paused ? 'source-paused' : 'source-failing', source: failing.source, failures: failing.failed, lastError: failing.lastError });
  }

  for (const kind of PNCP_JOB_KINDS) {
    const firstQueuedAt = await firstPncpQueuedAt(db, kind);
    if (firstQueuedAt === null) continue;
    const lastCompletedAt = await lastPncpCompletion(db, kind);
    if (pncpIsLate(lastCompletedAt, firstQueuedAt, options.now, settings.pncpLateAfterMs)) {
      problems.push({ type: 'pncp-late', kind, lastCompletedAt, firstQueuedAt });
    }
  }
  return problems;
}

/**
 * Se a fila tem trabalho: tarefa vencida ou o dia de Brasília ainda sem a tarefa de editais do PNCP (o dia virou com a
 * fila parada, e só o plano da fila cria as tarefas do dia). O supervisor do PC religa a fila parada quando há trabalho.
 */
export interface QueueDemand {
  dueJobs: number;
  todayPlanned: boolean;
}

/** Código de saída de `queue demand` quando a fila não tem trabalho (0: tem). */
export const QUEUE_NO_DEMAND_EXIT_CODE = 4;

export function queueHasDemand(demand: QueueDemand): boolean {
  return demand.dueJobs > 0 || !demand.todayPlanned;
}

export async function readQueueDemand(db: TendersDb, now: Date): Promise<QueueDemand> {
  const todayKey = collectionJobKey('PNCP_DIARIA', PNCP_COVERAGE_SOURCE, { day: brasiliaDate(now) });
  return { dueJobs: await countDueCollectionJobs(db, now), todayPlanned: await collectionJobExists(db, todayKey) };
}

const UNDEFINED_TABLE = '42P01';

function isUndefinedTable(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return Boolean(cause && typeof cause === 'object' && 'code' in cause && cause.code === UNDEFINED_TABLE);
}

/**
 * Avisos da fila para o painel de administração, só lendo (sem reparo). Vazio
 * enquanto a migration 0032 não estiver aplicada: o painel continua de pé.
 */
export async function readQueueAlerts(db: TendersDb, now: Date): Promise<string[]> {
  try {
    return (await superviseCollectionQueue(db, { now, repair: false })).map(describeQueueProblem);
  } catch (error) {
    if (isUndefinedTable(error)) return [];
    throw error;
  }
}

/** Texto curto de cada problema, para a notificação do Windows e o log. */
export function describeQueueProblem(problem: QueueProblem): string {
  switch (problem.type) {
    case 'stalled':
      return `${problem.jobs} tarefa(s) sem batimento devolvida(s) à fila: ${problem.sources.join(', ')}.`;
    case 'source-paused':
      return `Fonte ${problem.source} pausada após ${problem.failures} falhas. Último erro: ${problem.lastError ?? 'sem detalhe'}.`;
    case 'source-failing':
      return `Fonte ${problem.source} com ${problem.failures} falhas seguidas. Último erro: ${problem.lastError ?? 'sem detalhe'}.`;
    case 'pncp-late': {
      const part = problem.kind === 'PNCP_CONTRATOS' ? 'Os contratos do PNCP' : 'A rotina do PNCP (editais)';
      return problem.lastCompletedAt
        ? `${part}: nada concluído desde ${problem.lastCompletedAt}.`
        : `${part}: nenhuma conclusão pela fila desde ${problem.firstQueuedAt ?? 'a ativação'}.`;
    }
  }
}
