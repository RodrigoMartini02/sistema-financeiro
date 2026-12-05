import { setTimeout as wait } from 'node:timers/promises';
import { databaseHost } from './config';
import { contractDailyWindowCompleted, runContractReminders, runContractsBackfill, runContractsDaily, runRecentContractsRepair } from './contractRuns';
import { FEDERAL_STEPS, WINNERS_STEPS, dailyJobSteps, type DailyJobStep } from './dailyRoutineSteps';
import { runFederalCycle, runFederalLoad } from './federalRuns';
import { createCollectorLogger } from './logger';
import { runDueMunicipalRefresh } from './municipalRefresh';
import { runQueuedMunicipalHistory } from './municipalRuns';
import { PNCP_UNAVAILABLE } from './pncpClient';
import { runResultsBackfill, runResultsDaily } from './resultRuns';
import { noticeDailyWindowCompleted, runDeadlineReminders, runIncremental, runNoticesBackfill, runSweep, type CollectorContext, type RunOutcome } from './runs';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { createCollectorRuntime, type CollectorRuntime } from './runtime';
import type { ObjectStorageMetrics } from '../objectStorage';

// Rotina diária de Licitações (`npm run daily-jobs`, dailyRoutineCli.ts): roda no Cron Job do Render ou na
// máquina própria. As etapas rodam em sequência; uma etapa que falha não impede as seguintes.
// O log sai em JSON, uma linha por evento, como o do coletor. A rotina de planos de Finanças não faz parte dela.

/** O que cada etapa recebe além do contexto: o instante em que a rotina inteira precisa ter acabado. */
export interface StepLimits {
  deadlineAt: number;
}

const TENDERS_RUNS: Record<Exclude<DailyJobStep, 'tenders-municipal-refresh'>, (context: CollectorContext, limits: StepLimits) => Promise<RunOutcome>> = {
  'tenders-incremental': (context, { deadlineAt }) => runIncremental(context, { deadlineAt: Math.min(deadlineAt, context.now().getTime() + 45 * 60_000) }),
  'tenders-notices-backfill': (context, { deadlineAt }) => runNoticesBackfill(context, Math.min(deadlineAt, context.now().getTime() + 30 * 60_000)),
  'tenders-municipal-history': (context, { deadlineAt }) => runQueuedMunicipalHistory(context, Math.min(deadlineAt, context.now().getTime() + 30 * 60_000)),
  'tenders-sweep': (context, { deadlineAt }) => runSweep(context, Math.min(deadlineAt, context.now().getTime() + 60 * 60_000)),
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
const BYTES_PER_MB = 1024 * 1024;

export type StepResult = 'success' | 'skipped';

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
export async function runTendersStep(step: DailyJobStep, context: CollectorContext, limits: StepLimits): Promise<StepResult> {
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
  const run = TENDERS_RUNS[step];
  let outcome = await run(context, limits);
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
  return 'success';
}

/** Roda as etapas do dia. Devolve true se nenhuma falhou. */
export async function runDailyJobs(env: NodeJS.ProcessEnv, now: Date = new Date()): Promise<boolean> {
  const logger = createCollectorLogger('info');
  const steps = dailyJobSteps(now);
  const failedSteps: DailyJobStep[] = [];
  const limits: StepLimits = { deadlineAt: now.getTime() + ROUTINE_DEADLINE_MINUTES * 60_000 };
  const collector: { runtime: CollectorRuntime | null } = { runtime: null };

  // O banco do coletor só é aberto na primeira etapa de Licitações.
  const collectorContext = (): CollectorContext => {
    if (!collector.runtime) {
      collector.runtime = createCollectorRuntime(env);
      logger.info('Coletor de licitações', { database: databaseHost(collector.runtime.context.config.databaseUrl) });
    }
    return collector.runtime.context;
  };

  logger.info('Rotina diária iniciada', { steps });
  let lock: Awaited<ReturnType<typeof tryAcquireCollectorLock>> = null;
  try {
    const context = collectorContext();
    lock = await tryAcquireCollectorLock(context.pool, COLLECTOR_LOCK_KEYS.orchestration);
    if (!lock) {
      logger.warn('Rotina adiada: outro processo de coleta está ativo');
      return false;
    }
    for (const step of steps) {
      const startedAt = Date.now();
      const storageBefore = collector.runtime?.context.storage?.metrics?.() ?? null;
      const before = collector.runtime ? await collectorResourceMetrics(collector.runtime.context, `${step}:inicio`) : {};
      logger.info('Etapa iniciada', { step, rssMb: rssMb(), ...before });
      try {
        const result = await runTendersStep(step, collectorContext(), limits);
        // O rssMb de cada etapa mostra, em produção, se a memória do processo volta ao nível de antes entre elas.
        const metrics = collector.runtime ? await collectorResourceMetrics(collector.runtime.context, `${step}:fim`) : null;
        logger.info('Etapa finalizada', {
          step,
          result,
          durationMs: Date.now() - startedAt,
          rssMb: rssMb(),
          ...metrics,
          storageDelta: storageDifference(metrics?.storage ?? null, storageBefore),
        });
      } catch (error) {
        failedSteps.push(step);
        const metrics = collector.runtime ? await collectorResourceMetrics(collector.runtime.context, `${step}:falha`) : null;
        logger.error('Etapa falhou', {
          step,
          durationMs: Date.now() - startedAt,
          error,
          ...metrics,
          storageDelta: storageDifference(metrics?.storage ?? null, storageBefore),
        });
      }
    }
  } finally {
    try {
      await lock?.release();
    } finally {
      if (collector.runtime) await collector.runtime.close();
    }
  }

  const metrics = collector.runtime ? await collectorResourceMetrics(collector.runtime.context, 'rotina:fim') : {};
  logger.info('Rotina diária finalizada', { failedSteps, ...metrics });
  return failedSteps.length === 0;
}
