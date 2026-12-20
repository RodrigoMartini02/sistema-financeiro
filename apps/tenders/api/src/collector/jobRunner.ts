import { availableParallelism, freemem } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import type { CollectionJobKind } from '../domains';
import { recordCoverage, type CoverageUpdate } from './coverageMap';
import type { TendersDb } from './database';
import {
  completeCollectionJob,
  deferCollectionJob,
  failCollectionJob,
  heartbeatCollectionJob,
  reserveCollectionJob,
  runningCollectionJobs,
  type CollectionJob,
  type RunningJobs,
} from './jobQueue';

// Executor da fila: enquanto houver tarefa, memória livre e vaga no portal,
// reserva a próxima e a entrega ao tratador do tipo dela. Cada tarefa leva o
// recorte do começo ao fim (coletar, guardar no R2 e publicar no sistema);
// o executor marca o batimento enquanto ela roda e fecha o resultado na fila.

export interface JobHandlerContext {
  signal: AbortSignal;
  /** Grava o batimento (e detalhes de progresso); falso quando a tarefa já não é deste executor. */
  heartbeat(details?: Record<string, unknown>): Promise<boolean>;
}

export interface JobHandlerResult {
  runId?: number | null;
  details?: Record<string, unknown>;
  coverage?: ReadonlyArray<Omit<CoverageUpdate, 'now'>>;
}

export type JobHandler = (job: CollectionJob, context: JobHandlerContext) => Promise<JobHandlerResult>;
export type JobHandlers = Partial<Record<CollectionJobKind, JobHandler>>;

/** Falha que não melhora com nova tentativa (recorte inválido, fonte que mudou de formato). */
export class PermanentJobError extends Error {
  override name = 'PermanentJobError';
}

/** Código de saída do filho que não falhou, só adiou trabalho (trava ocupada, falta de recursos). EX_TEMPFAIL. */
export const DEFERRED_EXIT_CODE = 75;

/** A tarefa não pôde trabalhar agora: volta à fila em DEFERRAL_DELAY_MS, sem gastar tentativa. */
export class DeferredJobError extends Error {
  override name = 'DeferredJobError';
}

export interface RunnerLimits {
  maxParallel: number;
  /** Execuções simultâneas por fonte (portal); as ausentes usam defaultPerSource. */
  perSource: Readonly<Record<string, number>>;
  defaultPerSource: number;
  /**
   * Tipos que gravam sob a mesma trava do banco (repository.ts): de cada grupo,
   * só uma tarefa por vez, para não gastar tentativas esperando a trava.
   */
  exclusiveGroups: ReadonlyArray<readonly CollectionJobKind[]>;
  /** Memória que fica livre para o resto da máquina. */
  minFreeMemoryBytes: number;
  /** Memória reservada por tarefa ao admitir mais uma. */
  memoryPerJobBytes: number;
}

const MB = 1024 ** 2;

/** Limites padrão: um por núcleo, um por vez no SIGPub e no PNCP (bloqueiam rajadas), dois nos demais portais. */
export function defaultRunnerLimits(cpus: number = availableParallelism()): RunnerLimits {
  return {
    maxParallel: Math.max(1, cpus),
    perSource: { pncp: 1, 'diario-sigpub': 1 },
    defaultPerSource: 2,
    // PNCP e histórico dos TCEs usam a trava de editais e a de contratos; a publicação de diários, a do acervo.
    exclusiveGroups: [['PNCP_DIARIA', 'FONTE_MUNICIPAL'], ['DIARIO_PUBLICACAO']],
    minFreeMemoryBytes: 1_050 * MB,
    memoryPerJobBytes: 300 * MB,
  };
}

/**
 * Quantas tarefas podem começar agora, pelo limite de paralelismo e pela memória livre.
 * Com nada rodando, uma sempre pode: a memória limita o paralelismo, não impede a fila de andar.
 */
export function admissionSlots(running: number, freeMemoryBytes: number, limits: RunnerLimits): number {
  const byCount = limits.maxParallel - running;
  const byMemory = Math.floor((freeMemoryBytes - limits.minFreeMemoryBytes) / limits.memoryPerJobBytes);
  const slots = Math.max(0, Math.min(byCount, byMemory));
  return running === 0 && byCount > 0 ? Math.max(1, slots) : slots;
}

/** Fontes que já estão no limite de execuções simultâneas. */
export function saturatedSources(running: readonly RunningJobs[], limits: RunnerLimits): string[] {
  const bySource = new Map<string, number>();
  for (const row of running) bySource.set(row.source, (bySource.get(row.source) ?? 0) + row.running);
  return [...bySource]
    .filter(([source, count]) => count >= (limits.perSource[source] ?? limits.defaultPerSource))
    .map(([source]) => source)
    .sort();
}

/** Tipos que podem sair agora: os com tratador, menos os de um grupo exclusivo já em execução. */
export function availableKinds(
  registered: readonly CollectionJobKind[], running: readonly RunningJobs[], limits: RunnerLimits,
): CollectionJobKind[] {
  const busy = new Set(running.filter((row) => row.running > 0).map((row) => row.kind));
  return registered.filter((kind) => !limits.exclusiveGroups.some((group) => group.includes(kind) && group.some((other) => busy.has(other))));
}

export type RunnerEvent =
  | { type: 'started'; job: CollectionJob }
  | { type: 'completed'; job: CollectionJob }
  | { type: 'failed'; job: CollectionJob; error: string; willRetry: boolean }
  | { type: 'deferred'; job: CollectionJob; reason: string; nextAttemptAt: string }
  | { type: 'lost'; job: CollectionJob }
  | { type: 'waiting'; running: number; reason: 'memory' | 'parallel' | 'idle' };

export interface RunnerOptions {
  db: TendersDb;
  handlers: JobHandlers;
  worker: string;
  limits: RunnerLimits;
  signal: AbortSignal;
  now?: () => Date;
  freeMemory?: () => number;
  heartbeatMs?: number;
  pollMs?: number;
  /** Termina quando não houver tarefa pronta nem em execução (rodadas agendadas). */
  exitWhenIdle?: boolean;
  onEvent?: (event: RunnerEvent) => void;
}

export interface RunnerSummary {
  completed: number;
  failed: number;
  deferred: number;
  lost: number;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function runCollectionQueue(options: RunnerOptions): Promise<RunnerSummary> {
  const now = options.now ?? (() => new Date());
  const freeMemory = options.freeMemory ?? freemem;
  const heartbeatMs = options.heartbeatMs ?? 60_000;
  const pollMs = options.pollMs ?? 30_000;
  const kinds = (Object.keys(options.handlers) as CollectionJobKind[]).filter((kind) => options.handlers[kind]);
  const running = new Map<number, Promise<void>>();
  const summary: RunnerSummary = { completed: 0, failed: 0, deferred: 0, lost: 0 };
  const emit = (event: RunnerEvent) => options.onEvent?.(event);

  const execute = async (job: CollectionJob, handler: JobHandler) => {
    const controller = new AbortController();
    const stop = () => controller.abort(options.signal.reason);
    options.signal.addEventListener('abort', stop, { once: true });
    let owned = true;
    const heartbeat = async (details?: Record<string, unknown>) => {
      owned = owned && await heartbeatCollectionJob(options.db, job, now(), details);
      if (!owned) controller.abort(new Error('A tarefa foi devolvida à fila pelo supervisor.'));
      return owned;
    };
    const timer = setInterval(() => { heartbeat().catch(() => undefined); }, heartbeatMs);
    emit({ type: 'started', job });
    try {
      const result = await handler(job, { signal: controller.signal, heartbeat });
      if (!owned || !await completeCollectionJob(options.db, job, now(), result)) {
        summary.lost += 1;
        emit({ type: 'lost', job });
        return;
      }
      for (const coverage of result.coverage ?? []) {
        await recordCoverage(options.db, { ...coverage, now: now() });
      }
      summary.completed += 1;
      emit({ type: 'completed', job });
    } catch (error) {
      if (!owned) {
        summary.lost += 1;
        emit({ type: 'lost', job });
        return;
      }
      if (error instanceof DeferredJobError) {
        const deferral = await deferCollectionJob(options.db, job, now(), error);
        if (!deferral) {
          summary.lost += 1;
          emit({ type: 'lost', job });
          return;
        }
        summary.deferred += 1;
        emit({ type: 'deferred', job, reason: message(error), nextAttemptAt: deferral.nextAttemptAt.toISOString() });
        return;
      }
      const outcome = await failCollectionJob(options.db, job, now(), error, { retryable: !(error instanceof PermanentJobError) });
      summary.failed += 1;
      emit({ type: 'failed', job, error: message(error), willRetry: outcome?.state === 'AGUARDANDO' });
    } finally {
      clearInterval(timer);
      options.signal.removeEventListener('abort', stop);
    }
  };

  while (!options.signal.aborted) {
    const slots = admissionSlots(running.size, freeMemory(), options.limits);
    let reserved = 0;
    for (let slot = 0; slot < slots && !options.signal.aborted; slot += 1) {
      const current = await runningCollectionJobs(options.db);
      const allowed = availableKinds(kinds, current, options.limits);
      if (allowed.length === 0) break;
      const busySources = saturatedSources(current, options.limits);
      const job = await reserveCollectionJob(options.db, { worker: options.worker, now: now(), busySources, kinds: allowed });
      if (!job) break;
      reserved += 1;
      const handler = options.handlers[job.kind];
      if (!handler) throw new Error(`Sem tratador para ${job.kind}.`);
      const task = execute(job, handler).catch(() => undefined).finally(() => running.delete(job.id));
      running.set(job.id, task);
    }
    if (reserved === 0) {
      if (running.size === 0 && options.exitWhenIdle) break;
      emit({
        type: 'waiting',
        running: running.size,
        reason: slots > 0 ? 'idle' : running.size >= options.limits.maxParallel ? 'parallel' : 'memory',
      });
    }
    await Promise.race([...running.values(), delay(pollMs, undefined, { signal: options.signal }).catch(() => undefined)]);
  }
  await Promise.allSettled(running.values());
  return summary;
}
