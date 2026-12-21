import { setTimeout as wait } from 'node:timers/promises';
import { databaseHost } from './config';
import { contractDailyWindowCompleted, runContractReminders, runContractsBackfill, runContractsDaily, runRecentContractsRepair } from './contractRuns';
import { prepareDailySlot, readDailySlot, saveDailyProgress, type ScheduledDailyRun } from './dailySchedule';
import { FEDERAL_STEPS, WINNERS_STEPS, dailyJobSteps, type DailyJobStep, type DailyRoutinePart } from './dailyRoutineSteps';
import { runFederalCycle, runFederalLoad } from './federalRuns';
import { createCollectorLogger } from './logger';
import { runDueMunicipalRefresh } from './municipalRefresh';
import { runQueuedMunicipalHistory } from './municipalRuns';
import { PNCP_UNAVAILABLE } from './pncpClient';
import { recordedQueryWindows } from './queryWindows';
import { runResultsBackfill, runResultsDaily } from './resultRuns';
import { droppedByDatabase, isTransientDbError } from './dbRetry';
import { COLLECTOR_LOCK_BUSY, noticeDailyWindowCompleted, runDeadlineReminders, runIncremental, runNoticesBackfill, type CollectorContext, type RunOutcome } from './runs';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { createCollectorRuntime } from './runtime';
import { runSupervisedSweep } from './sweepSupervisor';
import type { ObjectStorageMetrics } from '../objectStorage';

// Rotina diária de Licitações (`npm run daily-jobs`, dailyRoutineCli.ts): roda no Cron Job do Render ou na
// máquina própria. As etapas rodam em sequência; uma etapa que falha não impede as seguintes.
// O log sai em JSON, uma linha por evento, como o do coletor. A rotina de planos de Finanças não faz parte dela.

/** O que cada etapa recebe além do contexto: o instante em que a rotina inteira precisa ter acabado. */
export interface StepLimits {
  deadlineAt: number;
  scheduled?: boolean;
}

const TENDERS_RUNS: Record<Exclude<DailyJobStep, 'tenders-municipal-refresh' | 'tenders-sweep'>, (context: CollectorContext, limits: StepLimits) => Promise<RunOutcome>> = {
  'tenders-incremental': (context, { deadlineAt }) => runIncremental(context, { deadlineAt: Math.min(deadlineAt, context.now().getTime() + 45 * 60_000) }),
  'tenders-notices-backfill': (context, { deadlineAt }) => runNoticesBackfill(context, Math.min(deadlineAt, context.now().getTime() + 30 * 60_000)),
  'tenders-municipal-history': (context, { deadlineAt }) => runQueuedMunicipalHistory(context, Math.min(deadlineAt, context.now().getTime() + 30 * 60_000)),
  'tenders-deadline-reminders': runDeadlineReminders,
  'tenders-contracts-daily': (context, { deadlineAt }) => runContractsDaily(context, { deadlineAt }),
  'tenders-contract-reminders': runContractReminders,
  'tenders-contracts-repair': (context, { deadlineAt }) => runRecentContractsRepair(context, deadlineAt),
  // Só com TENDERS_WINNERS_ENABLED=1 (ver runTendersStep).
  'tenders-winners-daily': runResultsDaily,
  // Sem o R2 configurado, sem dia pendente ou sem tempo na rotina, a etapa é pulada com o motivo no log.
  'tenders-contracts-backfill': (context, { deadlineAt }) => runContractsBackfill(context, { deadlineAt }),
  // Só com TENDERS_FEDERAL_ENABLED=1 (ver runTendersStep). Usam só o tempo que sobrar da rotina.
  'tenders-federal-cycle': (context, { deadlineAt }) => runFederalCycle(context, { deadlineAt }),
  'tenders-federal-backfill': (context, { deadlineAt }) => runFederalLoad(context, { deadlineAt }),
  // A carga dos vencedores usa só o tempo que sobrar da rotina, e sem tempo a etapa é pulada (não falha).
  'tenders-winners-backfill': (context, { deadlineAt }) => runResultsBackfill(context, { deadlineAt }),
};

/**
 * Prazo da rotina inteira para as cargas em blocos: o Cron Job do Render tem limite de 12 h por execução, e esta é a
 * margem de 30 min antes dele. A carga de contratos e as etapas dos federais e dos vencedores usam só o tempo que
 * sobrar (menos a folga de cada bloco), e uma etapa sem tempo é pulada, sem falhar.
 */
const ROUTINE_DEADLINE_MINUTES = 690;
const CONTRACT_RETRY_DELAY_MS = 15 * 60_000;
const DAILY_LOCK_RETRY_MS = 60_000;
const DAILY_FAILURE_RETRY_MS = 5 * 60_000;
/**
 * Etapa pulada por trava ocupada: tenta de novo nesse intervalo, por até LOCK_WAIT_MAX_MS. Na fila, a publicação de
 * diários roda junto com o PNCP e segura a trava dos contratos ou a das coletas só por um lote curto.
 */
export const LOCK_WAIT_INTERVAL_MS = 60_000;
export const LOCK_WAIT_MAX_MS = 30 * 60_000;
/** Etapa que caiu por queda de conexão do banco: roda de novo depois dessas esperas (2 min e 5 min). */
export const DB_DROP_RETRY_DELAYS_MS: readonly number[] = [2 * 60_000, 5 * 60_000];
const BYTES_PER_MB = 1024 * 1024;

export type StepResult = 'success' | 'skipped';

/**
 * Roda a etapa e, se ela cair por queda de conexão do banco (execução marcada como tal ou erro que escapa dela), roda de
 * novo depois de cada espera de DB_DROP_RETRY_DELAYS_MS, sem passar do prazo da rotina. A etapa pode ser refeita: as
 * gravações substituem os registros e o progresso das consultas só é confirmado depois de gravado.
 */
export async function runRetryingDbDrop(
  run: () => Promise<RunOutcome>,
  context: Pick<CollectorContext, 'logger' | 'now'>,
  step: DailyJobStep,
  deadlineAt: number,
  pause: (ms: number) => Promise<unknown> = wait,
): Promise<RunOutcome> {
  for (let attempt = 0; ; attempt += 1) {
    let outcome: RunOutcome | undefined;
    let failure: unknown;
    let failed = false;
    try {
      outcome = await run();
    } catch (error) {
      failure = error;
      failed = true;
    }
    const dropped = failed
      ? isTransientDbError(failure)
      : outcome !== undefined && !outcome.skipped && outcome.status === 'FALHA' && droppedByDatabase(outcome.details);
    const delayMs = DB_DROP_RETRY_DELAYS_MS[attempt];
    if (!dropped || delayMs === undefined || context.now().getTime() + delayMs >= deadlineAt) {
      if (failed) throw failure;
      return outcome!;
    }
    context.logger.warn(`Banco caiu na etapa; nova tentativa em ${delayMs / 60_000} min`, { step, attempt: attempt + 1 });
    await pause(delayMs);
  }
}

/**
 * Roda a etapa e, enquanto ela for pulada por trava ocupada, tenta de novo a cada LOCK_WAIT_INTERVAL_MS, por até
 * LOCK_WAIT_MAX_MS e sem passar do prazo da rotina. Esgotada a espera, devolve a etapa pulada (quem chama decide).
 */
export async function runWaitingForLock(
  run: () => Promise<RunOutcome>,
  context: Pick<CollectorContext, 'logger' | 'now'>,
  step: DailyJobStep,
  deadlineAt: number,
  pause: (ms: number) => Promise<unknown> = wait,
): Promise<RunOutcome> {
  let giveUpAt: number | null = null;
  for (;;) {
    const outcome = await run();
    if (!outcome.skipped || outcome.reason !== COLLECTOR_LOCK_BUSY) return outcome;
    const nowMs = context.now().getTime();
    giveUpAt ??= Math.min(deadlineAt, nowMs + LOCK_WAIT_MAX_MS);
    if (nowMs + LOCK_WAIT_INTERVAL_MS > giveUpAt) return outcome;
    context.logger.warn('Trava ocupada; nova tentativa em 1 min', { step });
    await pause(LOCK_WAIT_INTERVAL_MS);
  }
}

/** Memória residente do processo em MB: a rotina roda todas as etapas no mesmo processo, e é o que o log acompanha. */
function rssMb(): number {
  return Math.round(process.memoryUsage().rss / BYTES_PER_MB);
}

/** Só métricas: uma falha de medição não impede uma etapa independente. */
export async function collectorResourceMetrics(context: CollectorContext, phase: string) {
  if (context.resourceBudget) {
    try {
      await context.resourceBudget.sample(phase);
    } catch {
      // A admissão do trabalho faz sua própria verificação estrita de capacidade.
      // O resumo conserva a falha de medição e o último valor conhecido.
    }
  }
  return {
    resources: context.resourceBudget?.summary() ?? null,
    storage: context.storage?.metrics?.() ?? null,
  };
}

function storageDifference(after: ObjectStorageMetrics | null, before: ObjectStorageMetrics | null): ObjectStorageMetrics | null {
  if (!after) {
    return null;
  }
  return Object.fromEntries(
    Object.entries(after).map(([key, value]) => [key, value - (before?.[key as keyof ObjectStorageMetrics] ?? 0)]),
  ) as unknown as ObjectStorageMetrics;
}

/**
 * Uma execução do coletor. FALHA vira erro; coleta pulada (trava ocupada) não. As etapas dos vencedores só rodam com
 * TENDERS_WINNERS_ENABLED=1 e as dos contratos federais, com TENDERS_FEDERAL_ENABLED=1; desligadas, são puladas com o
 * motivo no log (os comandos da CLI funcionam sempre).
 */
export async function runTendersStep(
  step: DailyJobStep, context: CollectorContext, limits: StepLimits, env: NodeJS.ProcessEnv = process.env,
): Promise<StepResult> {
  if (context.config.coverage === 'municipal' && (FEDERAL_STEPS.has(step) || WINNERS_STEPS.has(step))) {
    context.logger.info('Etapa fora da cobertura municipal', { step });
    return 'skipped';
  }
  if (WINNERS_STEPS.has(step) && !context.config.winners.enabled) {
    context.logger.info('Vencedores desligados: etapa pulada', { step });
    return 'skipped';
  }
  if (FEDERAL_STEPS.has(step) && !context.config.federal.enabled) {
    context.logger.info('Contratos federais desligados: etapa pulada', { step });
    return 'skipped';
  }
  if (step === 'tenders-municipal-refresh') {
    const deadlineAt = Math.min(limits.deadlineAt, context.now().getTime() + (context.config.municipalRefreshMinutes ?? 20) * 60_000);
    const summary = await runDueMunicipalRefresh(context, deadlineAt);
    if (summary.failed > 0) throw new Error(`Atualização de fontes municipais incompleta em ${summary.failed} de ${summary.attempted} lotes.`);
    return summary.attempted > 0 ? 'success' : 'skipped';
  }
  if (step === 'tenders-sweep') {
    const result = await runSupervisedSweep(context, env, limits.deadlineAt);
    if (result === 'skipped' && limits.scheduled) throw new Error('Varredura adiada pela trava de editais.');
    return result;
  }
  const run = TENDERS_RUNS[step];
  let outcome = await runRetryingDbDrop(
    () => runWaitingForLock(() => run(context, limits), context, step, limits.deadlineAt), context, step, limits.deadlineAt);
  if (step === 'tenders-contracts-daily' && !contractDailyWindowCompleted(outcome)) {
    if (context.config.coverage !== 'municipal' && !outcome.skipped &&
        outcome.details['pncpInterrupted'] === true && outcome.details['stoppedBy'] !== PNCP_UNAVAILABLE &&
        context.now().getTime() + CONTRACT_RETRY_DELAY_MS + 30 * 60_000 < limits.deadlineAt) {
      context.logger.warn('Consultas de contratos incompletas no PNCP. Nova tentativa em 15 minutos', { runId: outcome.runId });
      await wait(CONTRACT_RETRY_DELAY_MS);
      outcome = await runContractsDaily(context, { deadlineAt: limits.deadlineAt, retry: outcome });
    }
    if (!contractDailyWindowCompleted(outcome)) {
      const detail = outcome.skipped ? outcome.reason : `execução ${outcome.runId}`;
      throw new Error(`A coleta de contratos ficou com consultas incompletas (${detail})`);
    }
  }
  if (outcome.skipped) {
    context.logger.warn('Etapa pulada', { step, reason: outcome.reason });
    if (limits.scheduled && outcome.reason === COLLECTOR_LOCK_BUSY) {
      throw new Error(`Etapa adiada pela trava: ${step}`);
    }
    return 'skipped';
  }
  if (step === 'tenders-incremental' && !noticeDailyWindowCompleted(outcome)) {
    throw new Error(`A coleta de editais ficou com janelas pendentes (execução ${outcome.runId})`);
  }
  if (step === 'tenders-contracts-repair' && !contractDailyWindowCompleted(outcome)) {
    throw new Error(`O reparo de contratos ficou incompleto (execução ${outcome.runId})`);
  }
  if (step === 'tenders-municipal-history' && outcome.details['completed'] !== true) {
    throw new Error(`A fonte municipal ficou com a janela pendente (execução ${outcome.runId})`);
  }
  if (outcome.status === 'FALHA') {
    throw new Error(`A execução ${outcome.runId} do coletor terminou com FALHA`);
  }
  if (step === 'tenders-notices-backfill') {
    const windows = recordedQueryWindows(outcome.details);
    const confirmed = windows.filter(({ completed }) => completed).length;
    context.logger.info('Progresso do bloco histórico de editais', {
      runId: outcome.runId, confirmed, pending: windows.length - confirmed, stoppedBy: outcome.details['stoppedBy'],
    });
  }
  return 'success';
}

async function runDailyRound(
  context: CollectorContext, env: NodeJS.ProcessEnv, planDate: Date, limits: StepLimits, scheduledRun?: ScheduledDailyRun,
  part?: DailyRoutinePart,
): Promise<'success' | 'busy' | 'incomplete'> {
  const logger = createCollectorLogger('info');
  const steps = dailyJobSteps(planDate, scheduledRun?.recoverSweep, part);
  // A parte de contratos tem trava de orquestração própria: roda num processo à parte, ao lado da de editais.
  const lockKey = part === 'contratos' ? COLLECTOR_LOCK_KEYS.contractsOrchestration : COLLECTOR_LOCK_KEYS.orchestration;
  const lock = await tryAcquireCollectorLock(context.pool, lockKey);
  if (!lock) {
    logger.warn('Rotina adiada: outro processo de coleta está ativo', { scheduledAt: scheduledRun?.scheduledAt });
    return 'busy';
  }
  try {
    const slot = scheduledRun ? await readDailySlot(context.db, scheduledRun.id) : null;
    if (scheduledRun && !slot) throw new Error('Registro da rotina agendada não encontrado.');
    if (slot?.status === 'SUCESSO') return 'success';
    const completed = slot?.completedSteps ?? [];
    if (slot) await saveDailyProgress(context.db, slot.id, 'EXECUTANDO', completed, true);
    logger.info('Rotina diária iniciada', { steps, part, scheduledAt: slot?.scheduledAt, completed });
    for (const step of steps) {
      if (completed.includes(step)) continue;
      if (slot && Date.now() >= limits.deadlineAt) break;
      const startedAt = Date.now();
      const storageBefore = context.storage?.metrics?.() ?? null;
      const before = await collectorResourceMetrics(context, `${step}:inicio`);
      logger.info('Etapa iniciada', { step, rssMb: rssMb(), ...before });
      let result: StepResult;
      try {
        result = await runTendersStep(step, context, limits, env);
      } catch (error) {
        const metrics = await collectorResourceMetrics(context, `${step}:falha`);
        logger.error('Etapa falhou', { step, durationMs: Date.now() - startedAt, rssMb: rssMb(), error, ...metrics,
          storageDelta: storageDifference(metrics.storage, storageBefore) });
        continue;
      }
      completed.push(step);
      if (slot) await saveDailyProgress(context.db, slot.id, 'EXECUTANDO', completed);
      const metrics = await collectorResourceMetrics(context, `${step}:fim`);
      logger.info('Etapa finalizada', {
        step, result, durationMs: Date.now() - startedAt, rssMb: rssMb(), ...metrics,
        storageDelta: storageDifference(metrics.storage, storageBefore),
      });
    }
    const failedSteps = steps.filter((step) => !completed.includes(step));
    const complete = failedSteps.length === 0;
    if (slot) await saveDailyProgress(context.db, slot.id, complete ? 'SUCESSO' : 'PARCIAL', completed);
    const metrics = await collectorResourceMetrics(context, 'rotina:fim');
    logger.info(slot && !complete ? 'Rotina diária ainda tem etapas pendentes' : 'Rotina diária finalizada', { failedSteps, ...metrics });
    return complete ? 'success' : 'incomplete';
  } finally {
    await lock.release();
  }
}

/** Com `part`, só aquela parte da rotina (fila do PC); o modo agendado (`scheduleTime`) roda sempre a rotina inteira. */
export async function runDailyJobs(
  env: NodeJS.ProcessEnv, now: Date = new Date(), scheduleTime?: string, part?: DailyRoutinePart,
): Promise<boolean> {
  const runtime = createCollectorRuntime(env);
  const { context } = runtime;
  const logger = createCollectorLogger('info');
  logger.info('Coletor de licitações', { database: databaseHost(context.config.databaseUrl) });
  const deadlineAt = now.getTime() + ROUTINE_DEADLINE_MINUTES * 60_000;
  try {
    if (!scheduleTime) return await runDailyRound(context, env, now, { deadlineAt }, undefined, part) === 'success';
    while (Date.now() < deadlineAt) {
      const slot = await prepareDailySlot(context.db, new Date(), scheduleTime);
      if (!slot) return true;
      const outcome = await runDailyRound(context, env, new Date(slot.scheduledAt), { deadlineAt, scheduled: true }, slot);
      if (outcome === 'success') continue;
      const interval = outcome === 'busy' ? DAILY_LOCK_RETRY_MS : DAILY_FAILURE_RETRY_MS;
      if (Date.now() + interval >= deadlineAt) break;
      await wait(interval);
    }
    logger.error('A rotina diária parou com erro', { error: 'Prazo de retomada esgotado. As etapas pendentes foram preservadas.' });
    return false;
  } finally {
    await runtime.close();
  }
}
