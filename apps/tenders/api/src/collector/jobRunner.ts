import { availableParallelism, freemem } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import type { CollectionJobKind } from '../domains';
import { recordCoverage, type CoverageUpdate } from './coverageMap';
import type { TendersDb } from './database';
import { brasiliaDate } from './dates';
import { isTransientDbError, outageDecision, withDbRetry } from './dbRetry';
import {
  completeCollectionJob,
  deferCollectionJob,
  deferCollectionSource,
  failCollectionJob,
  heartbeatCollectionJob,
  JobFailureCause,
  nextDueCollectionJobAt,
  reserveCollectionJob,
  reserveCollectionJobs,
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

/** Resultado de uma tarefa dentro de um lote: o que o tratador simples devolveria ou lançaria. */
export type JobBatchItem = { ok: true; result: JobHandlerResult } | { ok: false; error: unknown };

/**
 * Tratador que atende várias tarefas do mesmo tipo e da mesma fonte de uma vez (o lote dos TCEs). O executor reserva a
 * tarefa principal e mais até `size - 1` companheiras; cada uma tem batimento e fechamento próprios.
 */
export interface JobBatchHandler {
  size: number;
  run(jobs: readonly CollectionJob[], context: JobHandlerContext): Promise<ReadonlyMap<number, JobBatchItem>>;
}
export type JobBatchHandlers = Partial<Record<CollectionJobKind, JobBatchHandler>>;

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

/** O comando caiu com código de queda nativa do Windows: falha comum, que o supervisor pode devolver à fila. */
export class NativeCrashJobError extends Error {
  override name = 'NativeCrashJobError';
}

/** O lote terminou sem o resultado desta tarefa: falha comum, que o supervisor pode devolver à fila. */
export class BatchResultMissingError extends Error {
  override name = 'BatchResultMissingError';
}

/** A causa passageira da falha, quando há uma (vai para os detalhes da tarefa). */
export function jobFailureCause(error: unknown): JobFailureCause | undefined {
  if (error instanceof NativeCrashJobError) return JobFailureCause.NativeCrash;
  if (error instanceof BatchResultMissingError) return JobFailureCause.BatchResultMissing;
  return undefined;
}

/** A fonte está fora do ar (código 69 do filho): adia a tarefa e põe a fonte inteira em espera. */
export class SourceUnavailableJobError extends DeferredJobError {
  override name = 'SourceUnavailableJobError';
}

/** Primeira espera de uma fonte fora do ar; dobra a cada queda seguida, até SOURCE_COOLDOWN_MAX_MS. */
export const SOURCE_COOLDOWN_FIRST_MS = 15 * 60_000;
export const SOURCE_COOLDOWN_MAX_MS = 6 * 60 * 60_000;

/** Espera da fonte depois de `streak` quedas seguidas: 15 min, 30 min, 1 h, 2 h, 4 h e no máximo 6 h. */
export function sourceCooldownMs(streak: number): number {
  const doublings = Math.max(0, Math.min(streak - 1, 10));
  return Math.min(SOURCE_COOLDOWN_FIRST_MS * 2 ** doublings, SOURCE_COOLDOWN_MAX_MS);
}

/** Quedas seguidas de cada fonte na rodada; uma tarefa concluída da fonte zera a contagem. */
export class SourceCooldowns {
  private readonly streaks = new Map<string, number>();

  /** Registra mais uma queda e devolve a espera da fonte. */
  unavailable(source: string): { streak: number; delayMs: number } {
    const streak = (this.streaks.get(source) ?? 0) + 1;
    this.streaks.set(source, streak);
    return { streak, delayMs: sourceCooldownMs(streak) };
  }

  available(source: string): void {
    this.streaks.delete(source);
  }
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

/**
 * Limites padrão: um por núcleo, um por vez no SIGPub e no PNCP (bloqueiam rajadas) e no arquivador do R2 (trava de
 * processo; a tarefa de ontem e a de hoje podem estar vencidas juntas), dois nos demais portais.
 */
export function defaultRunnerLimits(cpus: number = availableParallelism()): RunnerLimits {
  return {
    maxParallel: Math.max(1, cpus),
    perSource: { pncp: 1, 'diario-sigpub': 1, 'diario-arquivo-r2': 1 },
    defaultPerSource: 2,
    // Editais do PNCP e histórico dos TCEs disputam a trava de editais; contratos do PNCP e publicação de diários, a de
    // contratos (e a do acervo). Os TCEs também gravam contratos sob a trava de contratos: não rodam junto dos contratos
    // do PNCP (que a seguram por até 1h30). Cada grupo inclui o próprio tipo: um TCE por vez. A parte de contratos de um
    // TCE que ainda pega a trava ocupada (publicação de diários) espera por ela e, esgotada a espera, é adiada sem gastar
    // tentativa (cli.ts, código 75).
    exclusiveGroups: [['PNCP_DIARIA', 'FONTE_MUNICIPAL'], ['PNCP_CONTRATOS', 'DIARIO_PUBLICACAO'], ['PNCP_CONTRATOS', 'FONTE_MUNICIPAL']],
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

/** Próxima tarefa vencendo em até esse prazo: a rodada espera por ela em vez de encerrar. */
export const IDLE_WAIT_FOR_DUE_MS = 30 * 60_000;
/** Espera ociosa máxima de uma rodada com --exit-when-idle. */
export const MAX_IDLE_WAIT_MS = 60 * 60_000;

export type IdleDecision =
  | { action: 'exit' }
  | { action: 'wait'; reason: 'blocked' | 'upcoming'; until: Date };

/**
 * Rodada sem tarefa reservada e sem nada rodando neste executor: encerra só quando não há trabalho à vista.
 * Espera se outro executor tem tarefa em execução (ela termina ou o supervisor a devolve à fila) ou se a
 * próxima tarefa vence logo (adiamento, nova tentativa); nunca mais que MAX_IDLE_WAIT_MS desde que ficou ocioso.
 */
export function idleDecision(input: {
  runningElsewhere: number;
  nextDueAt: Date | null;
  idleSince: Date;
  now: Date;
}): IdleDecision {
  const limit = new Date(input.idleSince.getTime() + MAX_IDLE_WAIT_MS);
  if (input.now >= limit) return { action: 'exit' };
  if (input.runningElsewhere > 0) return { action: 'wait', reason: 'blocked', until: limit };
  if (input.nextDueAt && input.nextDueAt.getTime() - input.now.getTime() <= IDLE_WAIT_FOR_DUE_MS) {
    return { action: 'wait', reason: 'upcoming', until: input.nextDueAt < limit ? input.nextDueAt : limit };
  }
  return { action: 'exit' };
}

/** Disco livre abaixo do qual os downloads de diários não começam: folga acima dos 6,7 GB da publicação dos diários. */
export const DIARY_DOWNLOAD_MIN_FREE_DISK_BYTES = 10 * 1024 ** 3;

/**
 * Freio de disco (plano .plans/envio-ao-r2-no-ritmo-dos-downloads.md): abaixo do mínimo, as fontes listadas (os
 * downloads de diários) não começam; o arquivador, que libera o disco, e as demais fontes seguem.
 */
export interface DiskGuard {
  freeBytes: () => Promise<number>;
  minFreeBytes: number;
  sources: readonly string[];
}

/** Fontes seguradas pelo disco; sem medição (falhou), nenhuma. */
export function diskBlockedSources(freeBytes: number | null, guard: Pick<DiskGuard, 'minFreeBytes' | 'sources'>): readonly string[] {
  return freeBytes !== null && freeBytes < guard.minFreeBytes ? guard.sources : [];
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
  /** Fonte fora do ar: a tarefa e as demais ainda não iniciadas da fonte só saem a partir de nextAttemptAt. */
  | { type: 'source-unavailable'; job: CollectionJob; reason: string; nextAttemptAt: string; streak: number; deferredJobs: number }
  | { type: 'lost'; job: CollectionJob }
  /** Banco fora (queda de conexão): o executor espera e tenta de novo até MAX_DB_OUTAGE_MS. */
  | { type: 'db-unavailable'; error: string; since: string; jobId?: number }
  /** Sem tarefa pronta, mas com trabalho à vista: a rodada espera em vez de encerrar (uma vez por período). */
  | { type: 'idle-wait'; reason: 'blocked' | 'upcoming'; until: string }
  /** A data de Brasília mudou durante a rodada: o plano do novo dia foi feito (ou falhou e será tentado de novo). */
  | { type: 'replanned'; day: string }
  | { type: 'replan-failed'; day: string; error: string }
  | { type: 'waiting'; running: number; reason: 'memory' | 'parallel' | 'idle' }
  /** O disco passou do mínimo dos downloads de diários (low) ou voltou a ficar acima dele. */
  | { type: 'disk-low'; low: boolean; freeBytes: number; minFreeBytes: number }
  /** A medição do disco falhou: a fila segue sem o freio (uma vez por sequência de falhas). */
  | { type: 'disk-check-failed'; error: string };

export interface RunnerOptions {
  db: TendersDb;
  handlers: JobHandlers;
  /** Tipos atendidos em lote; valem no lugar do tratador simples do mesmo tipo. */
  batchHandlers?: JobBatchHandlers;
  worker: string;
  limits: RunnerLimits;
  signal: AbortSignal;
  now?: () => Date;
  freeMemory?: () => number;
  /** Freio de disco dos downloads de diários; sem ele, nenhuma fonte é segurada pelo disco. */
  diskGuard?: DiskGuard;
  heartbeatMs?: number;
  pollMs?: number;
  /** Termina quando não houver tarefa pronta nem em execução (rodadas agendadas). */
  exitWhenIdle?: boolean;
  /**
   * Plano do novo dia, chamado quando a data de Brasília muda durante a rodada. Sem ele, uma rodada longa
   * deixaria o PNCP e as publicações do dia seguinte fora da fila. Falhas não param o executor.
   */
  onNewDay?: (day: string) => Promise<void>;
  onEvent?: (event: RunnerEvent) => void;
}

/** Intervalo mínimo entre tentativas de replanejar quando o plano do novo dia falha. */
export const REPLAN_RETRY_MS = 5 * 60_000;

/** O plano do dia precisa ser refeito? (data de Brasília nova e sem tentativa recente). */
export function replanDue(plannedDay: string, today: string, lastAttemptAt: number | null, nowMs: number): boolean {
  return today !== plannedDay && (lastAttemptAt === null || nowMs - lastAttemptAt >= REPLAN_RETRY_MS);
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
  const kinds = [...new Set([
    ...(Object.keys(options.handlers) as CollectionJobKind[]).filter((kind) => options.handlers[kind]),
    ...(Object.keys(options.batchHandlers ?? {}) as CollectionJobKind[]).filter((kind) => options.batchHandlers?.[kind]),
  ])];
  const running = new Map<number, Promise<void>>();
  const summary: RunnerSummary = { completed: 0, failed: 0, deferred: 0, lost: 0 };
  const cooldowns = new SourceCooldowns();
  let diskLow = false;
  let diskCheckFailed = false;
  // Mede o disco uma vez por volta do laço e avisa só quando a situação muda.
  const diskBlocked = async (): Promise<readonly string[]> => {
    const guard = options.diskGuard;
    if (!guard) return [];
    let free: number;
    try {
      free = await guard.freeBytes();
      diskCheckFailed = false;
    } catch (error) {
      if (!diskCheckFailed) emit({ type: 'disk-check-failed', error: message(error) });
      diskCheckFailed = true;
      return [];
    }
    const blocked = diskBlockedSources(free, guard);
    if ((blocked.length > 0) !== diskLow) {
      diskLow = blocked.length > 0;
      emit({ type: 'disk-low', low: diskLow, freeBytes: free, minFreeBytes: guard.minFreeBytes });
    }
    return blocked;
  };
  const emit = (event: RunnerEvent) => options.onEvent?.(event);

  // Gravações do resultado: numa queda curta de conexão, tenta de novo em vez de perder o resultado.
  const retrying = <T>(operation: () => Promise<T>) => withDbRetry(operation);

  // Acompanha uma tarefa em execução: batimento periódico e cancelamento quando ela deixa de ser deste executor.
  const watch = (job: CollectionJob) => {
    const controller = new AbortController();
    const stop = () => controller.abort(options.signal.reason);
    options.signal.addEventListener('abort', stop, { once: true });
    let owned = true;
    let heartbeatFailingSince: Date | null = null;
    const heartbeat = async (details?: Record<string, unknown>) => {
      try {
        owned = owned && await heartbeatCollectionJob(options.db, job, now(), details);
        heartbeatFailingSince = null;
      } catch (error) {
        // Só a primeira falha de uma sequência vai ao log; o próximo batimento tenta de novo.
        if (!heartbeatFailingSince) {
          heartbeatFailingSince = now();
          emit({ type: 'db-unavailable', error: message(error), since: heartbeatFailingSince.toISOString(), jobId: job.id });
        }
        return owned;
      }
      if (!owned) controller.abort(new Error('A tarefa foi devolvida à fila pelo supervisor.'));
      return owned;
    };
    const timer = setInterval(() => { heartbeat().catch(() => undefined); }, heartbeatMs);
    emit({ type: 'started', job });
    return {
      signal: controller.signal,
      heartbeat,
      owned: () => owned,
      dispose: () => {
        clearInterval(timer);
        options.signal.removeEventListener('abort', stop);
      },
    };
  };
  type Watched = ReturnType<typeof watch>;

  // Fecha a tarefa na fila com o resultado do tratador (ou o erro dele), como sempre fez.
  const settle = async (job: CollectionJob, watched: Watched, produce: () => Promise<JobHandlerResult>) => {
    try {
      const result = await produce();
      if (!watched.owned() || !await retrying(() => completeCollectionJob(options.db, job, now(), result))) {
        summary.lost += 1;
        emit({ type: 'lost', job });
        return;
      }
      for (const coverage of result.coverage ?? []) {
        await retrying(() => recordCoverage(options.db, { ...coverage, now: now() }));
      }
      cooldowns.available(job.source);
      summary.completed += 1;
      emit({ type: 'completed', job });
    } catch (error) {
      if (!watched.owned()) {
        summary.lost += 1;
        emit({ type: 'lost', job });
        return;
      }
      if (error instanceof SourceUnavailableJobError) {
        const { streak, delayMs } = cooldowns.unavailable(job.source);
        const deferral = await retrying(() => deferCollectionJob(options.db, job, now(), error, delayMs));
        if (!deferral) {
          summary.lost += 1;
          emit({ type: 'lost', job });
          return;
        }
        // A espera da fonte é só uma otimização: se a gravação falhar, as próximas tarefas também adiam.
        const deferredJobs = await retrying(() => deferCollectionSource(options.db, job.source, deferral.nextAttemptAt, now()))
          .catch(() => 0);
        summary.deferred += 1;
        emit({ type: 'source-unavailable', job, reason: message(error), nextAttemptAt: deferral.nextAttemptAt.toISOString(), streak, deferredJobs });
        return;
      }
      if (error instanceof DeferredJobError) {
        const deferral = await retrying(() => deferCollectionJob(options.db, job, now(), error));
        if (!deferral) {
          summary.lost += 1;
          emit({ type: 'lost', job });
          return;
        }
        summary.deferred += 1;
        emit({ type: 'deferred', job, reason: message(error), nextAttemptAt: deferral.nextAttemptAt.toISOString() });
        return;
      }
      const outcome = await retrying(() =>
        failCollectionJob(options.db, job, now(), error, {
          retryable: !(error instanceof PermanentJobError),
          failureCause: jobFailureCause(error),
        }));
      summary.failed += 1;
      emit({ type: 'failed', job, error: message(error), willRetry: outcome?.state === 'AGUARDANDO' });
    }
  };

  const execute = async (job: CollectionJob, handler: JobHandler) => {
    const watched = watch(job);
    try {
      await settle(job, watched, () => handler(job, { signal: watched.signal, heartbeat: watched.heartbeat }));
    } finally {
      watched.dispose();
    }
  };

  // Lote: um tratador para várias tarefas; cada uma fecha com o próprio resultado. Uma tarefa que deixou de ser deste
  // executor cancela o lote (como a tarefa sozinha), e as outras recebem o erro do cancelamento.
  const executeBatch = async (jobs: readonly CollectionJob[], handler: JobBatchHandler) => {
    const watched = jobs.map(watch);
    try {
      const signal = AbortSignal.any(watched.map((entry) => entry.signal));
      const heartbeat = async (details?: Record<string, unknown>) =>
        (await Promise.all(watched.map((entry) => entry.heartbeat(details)))).every(Boolean);
      let items: ReadonlyMap<number, JobBatchItem> | null = null;
      let batchError: unknown = null;
      try {
        items = await handler.run(jobs, { signal, heartbeat });
      } catch (error) {
        batchError = error;
      }
      for (const [index, job] of jobs.entries()) {
        const item = items?.get(job.id);
        const produce = async (): Promise<JobHandlerResult> => {
          if (batchError !== null) throw batchError;
          if (!item) throw new BatchResultMissingError('O lote terminou sem resultado para esta tarefa.');
          if (!item.ok) throw item.error;
          return item.result;
        };
        try {
          await settle(job, watched[index]!, produce);
        } catch (error) {
          // A gravação do resultado falhou mesmo depois das novas tentativas: o supervisor devolve a tarefa à fila.
          emit({ type: 'db-unavailable', error: message(error), since: now().toISOString(), jobId: job.id });
        }
      }
    } finally {
      for (const entry of watched) entry.dispose();
    }
  };

  // Erro que encerra o executor; antes de sair, ele espera as tarefas em andamento (sem deixar filhos órfãos).
  let fatal: unknown = null;
  let outageSince: Date | null = null;
  const loopRetry = { signal: options.signal };
  // Rodada com --exit-when-idle: desde quando está sem tarefa e o motivo da espera já registrado no log.
  let idleSince: Date | null = null;
  let idleReason: 'blocked' | 'upcoming' | null = null;
  let lastRunning: RunningJobs[] = [];
  // Dia do último plano (o da partida é feito antes da rodada, por queueCli plan).
  let plannedDay = brasiliaDate(now());
  let replanAttemptAt: number | null = null;

  while (!options.signal.aborted) {
    const today = brasiliaDate(now());
    if (options.onNewDay && replanDue(plannedDay, today, replanAttemptAt, now().getTime())) {
      replanAttemptAt = now().getTime();
      try {
        await options.onNewDay(today);
        plannedDay = today;
        replanAttemptAt = null;
        emit({ type: 'replanned', day: today });
      } catch (error) {
        emit({ type: 'replan-failed', day: today, error: message(error) });
      }
    }
    const slots = admissionSlots(running.size, freeMemory(), options.limits);
    const heldByDisk = slots > 0 ? await diskBlocked() : [];
    let reserved = 0;
    let exitNow = false;
    try {
      for (let slot = 0; slot < slots && !options.signal.aborted; slot += 1) {
        const current = await withDbRetry(() => runningCollectionJobs(options.db), loopRetry);
        lastRunning = current;
        const allowed = availableKinds(kinds, current, options.limits);
        if (allowed.length === 0) break;
        const busySources = [...saturatedSources(current, options.limits), ...heldByDisk];
        const job = await withDbRetry(
          () => reserveCollectionJob(options.db, { worker: options.worker, now: now(), busySources, kinds: allowed }),
          loopRetry,
        );
        if (!job) break;
        reserved += 1;
        const batchHandler = options.batchHandlers?.[job.kind];
        const handler = options.handlers[job.kind];
        if (!batchHandler && !handler) throw new Error(`Sem tratador para ${job.kind}.`);
        let work: Promise<void>;
        if (batchHandler) {
          // As companheiras saem da mesma fonte; se a reserva delas falhar, o lote segue só com a principal.
          const companions = await withDbRetry(() => reserveCollectionJobs(options.db, {
            worker: options.worker, now: now(), kind: job.kind, source: job.source, limit: batchHandler.size - 1,
          }), loopRetry).catch((error: unknown) => {
            emit({ type: 'db-unavailable', error: message(error), since: now().toISOString(), jobId: job.id });
            return [];
          });
          work = executeBatch([job, ...companions], batchHandler);
        } else {
          work = execute(job, handler!);
        }
        const task = work
          .catch((error: unknown) => {
            // A gravação do resultado falhou mesmo depois das novas tentativas: o supervisor devolve a tarefa à fila.
            emit({ type: 'db-unavailable', error: message(error), since: now().toISOString(), jobId: job.id });
          })
          .finally(() => running.delete(job.id));
        running.set(job.id, task);
      }
      if (reserved === 0 && running.size === 0 && options.exitWhenIdle) {
        // Nada rodando aqui: tudo em execução na fila é de outro executor.
        idleSince ??= now();
        const nextDueAt = await withDbRetry(() => nextDueCollectionJobAt(options.db, kinds), loopRetry);
        const runningElsewhere = lastRunning.reduce((sum, row) => sum + row.running, 0);
        const decision = idleDecision({ runningElsewhere, nextDueAt, idleSince, now: now() });
        if (decision.action === 'exit') {
          exitNow = true;
        } else if (decision.reason !== idleReason) {
          idleReason = decision.reason;
          emit({ type: 'idle-wait', reason: decision.reason, until: decision.until.toISOString() });
        }
      } else if (reserved > 0 || running.size > 0) {
        idleSince = null;
        idleReason = null;
      }
      outageSince = null;
    } catch (error) {
      if (options.signal.aborted) break;
      if (!isTransientDbError(error)) {
        fatal = error;
        break;
      }
      outageSince ??= now();
      emit({ type: 'db-unavailable', error: message(error), since: outageSince.toISOString() });
      if (outageDecision(outageSince, now()) === 'give-up') {
        fatal = new Error(`Banco indisponível desde ${outageSince.toISOString()}: ${message(error)}`, { cause: error });
        break;
      }
    }
    if (exitNow) break;
    if (reserved === 0 && outageSince === null) {
      emit({
        type: 'waiting',
        running: running.size,
        reason: slots > 0 ? 'idle' : running.size >= options.limits.maxParallel ? 'parallel' : 'memory',
      });
    }
    await Promise.race([...running.values(), delay(pollMs, undefined, { signal: options.signal }).catch(() => undefined)]);
  }
  await Promise.allSettled(running.values());
  if (fatal) throw fatal;
  return summary;
}
