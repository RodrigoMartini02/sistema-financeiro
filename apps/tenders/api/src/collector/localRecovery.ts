import { setTimeout as wait } from 'node:timers/promises';
import type { PilotSphere } from '../config/coverage';
import { collectionStopReason } from './blockTime';
import { DAILY_MAX_WINDOW_DAYS, contractDailyWindowCompleted, runContractsDaily } from './contractRuns';
import { addCalendarDays, brasiliaDate } from './dates';
import { readMunicipalHistoryQueue, runMunicipalHistory } from './municipalRuns';
import { interleaveMunicipalSources } from './municipalSchedule';
import type { MunicipalWindow } from './municipalSources';
import type { QueryWindow } from './queryWindows';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { noticeDailyWindowCompleted, runIncremental, type CollectorContext, type RunOutcome } from './runs';

const MINUTE_MS = 60_000;
const CONTRACT_PUBLICATION_RESERVE_MINUTES = 15;
const NOTICE_BATCH_MINUTES = 45;
const SOURCE_BATCH_MINUTES = 30;
const REPAIR_PASSES = 3;
const REPAIR_DATASETS = ['notices', 'contracts'] as const;
type RepairDataset = (typeof REPAIR_DATASETS)[number];

export interface LocalRecoveryOptions {
  window: QueryWindow;
  apply: boolean;
  maxMinutes: number;
  pilotSphere?: PilotSphere;
  historyWindows: readonly MunicipalWindow[];
}

export function recoveryWindows({ from, to }: QueryWindow): QueryWindow[] {
  const windows: QueryWindow[] = [];
  for (let start = from; start <= to;) {
    const last = addCalendarDays(start, DAILY_MAX_WINDOW_DAYS);
    const end = last < to ? last : to;
    windows.push({ from: start, to: end });
    start = addCalendarDays(end, 1);
  }
  return windows;
}

function resultOf(outcome: RunOutcome, completed: boolean) {
  if (outcome.skipped) return { completed: false, reason: outcome.reason };
  return {
    completed,
    runId: outcome.runId,
    status: outcome.status,
    read: outcome.recordsRead,
    inserted: outcome.newCount,
    updated: outcome.updatedCount,
    pncpDuplicates: outcome.details['pncpDuplicates'],
    stoppedBy: outcome.details['stoppedBy'],
    retryAfter: outcome.details['pncpRetryAfter'],
    errors: outcome.details['errors'],
    sourceUnavailable: outcome.details['sourceUnavailable'],
    queries: outcome.details['queries'],
  };
}

interface RepairStep {
  dataset: RepairDataset;
  window: QueryWindow;
  complete: boolean;
}

async function tryRepairs(context: CollectorContext, steps: RepairStep[], deadlineAt: number, cooldown: Map<RepairDataset, number>) {
  for (const step of steps) {
    if (step.complete) continue;
    const { dataset, window } = step;
    const reserve = dataset === 'contracts' ? CONTRACT_PUBLICATION_RESERVE_MINUTES * MINUTE_MS : 0;
    if (context.now().getTime() < (cooldown.get(dataset) ?? 0) ||
      await collectionStopReason(context, deadlineAt - reserve)) continue;
    const outcome = dataset === 'notices'
      ? await runIncremental(context, {
        historicalWindow: window, deadlineAt: Math.min(deadlineAt, context.now().getTime() + NOTICE_BATCH_MINUTES * MINUTE_MS),
      })
      : await runContractsDaily(context, { repairWindow: window, deadlineAt });
    step.complete = dataset === 'notices' ? noticeDailyWindowCompleted(outcome) : contractDailyWindowCompleted(outcome);
    const retryAfter = outcome.skipped ? undefined : outcome.details['pncpRetryAfter'];
    if (typeof retryAfter === 'string') {
      const retryAt = Date.parse(retryAfter);
      if (Number.isFinite(retryAt)) cooldown.set(dataset, retryAt);
    }
    context.logger.info('Reparo PNCP', { dataset, window, ...resultOf(outcome, step.complete) });
  }
}

/** Usa os mesmos registros de progresso, travas e publicação que o cron. */
export async function runLocalRecovery(context: CollectorContext, options: LocalRecoveryOptions): Promise<boolean> {
  const today = brasiliaDate(context.now());
  if (options.window.to > today) throw new Error('A data final do reparo deve ser hoje ou anterior.');
  const scope = options.pilotSphere ?? 'municipal';
  const scoped = { ...context, config: { ...context.config, coverage: 'municipal' as const, pilotSphere: options.pilotSphere } };
  const windows = recoveryWindows(options.window);
  const stored = context.storage?.metrics?.();
  const deadlineAt = context.now().getTime() + options.maxMinutes * MINUTE_MS;
  const lock = options.apply ? await tryAcquireCollectorLock(context.pool, COLLECTOR_LOCK_KEYS.orchestration) : null;
  if (options.apply && !lock) throw new Error('Há outra rotina de coleta ativa. Tente novamente após a conclusão.');
  try {
    const queue = await readMunicipalHistoryQueue(scoped, options.historyWindows);
    const pending = interleaveMunicipalSources(
      queue.filter(({ confirmed }) => !confirmed).sort((a, b) => a.lastAttempt - b.lastAttempt),
    );
    context.logger.info('Plano da recuperação local', {
      apply: options.apply, scope, windows, maxMinutes: options.maxMinutes,
      historicalConfirmed: queue.length - pending.length,
      historicalEmpty: queue.filter(({ confirmed }) => confirmed?.recordsRead === 0).length,
      historicalPending: pending.length,
    });
    if (!options.apply) {
      for (const item of queue) {
        context.logger.info('Cobertura da fonte municipal', {
          key: item.key,
          status: item.confirmed ? item.confirmed.recordsRead === 0 ? 'empty' : 'complete' : item.sourceUnavailable ? 'unavailable' : 'pending',
          lastAttempt: item.lastAttempt, sourceUnavailable: item.sourceUnavailable,
        });
      }
      return true;
    }
    if (!context.storage) throw new Error('Configure o R2 antes de aplicar os reparos no acervo.');
    const repairs = windows.flatMap((window) => REPAIR_DATASETS.map((dataset) => ({ dataset, window, complete: false })));
    const cooldown = new Map<RepairDataset, number>();
    await tryRepairs(scoped, repairs, deadlineAt, cooldown);

    let pendingHistory = pending.length;
    for (const item of pending) {
      if (await collectionStopReason(scoped, deadlineAt)) break;
      const outcome = await runMunicipalHistory(scoped, item.window, item.dataset, Math.min(deadlineAt, scoped.now().getTime() + SOURCE_BATCH_MINUTES * MINUTE_MS));
      const completed = !outcome.skipped && outcome.status !== 'FALHA' && outcome.details['completed'] === true;
      pendingHistory -= Number(completed);
      scoped.logger.info('Importação de fonte municipal', { key: item.key, ...resultOf(outcome, completed) });
    }
    for (let attempt = 1; attempt < REPAIR_PASSES; attempt += 1) {
      const outstanding = repairs.filter((step) => !step.complete);
      if (outstanding.length === 0 || await collectionStopReason(scoped, deadlineAt)) break;
      const nextAttemptAt = Math.min(...outstanding.map(({ dataset }) => cooldown.get(dataset) ?? 0));
      const delay = nextAttemptAt - scoped.now().getTime();
      if (nextAttemptAt >= deadlineAt) break;
      if (delay > 0) {
        scoped.logger.info('Aguardando nova tentativa do PNCP', { delayMs: delay });
        await wait(delay);
      }
      await tryRepairs(scoped, outstanding, deadlineAt, cooldown);
    }
    const pendingRepairs = repairs.filter((step) => !step.complete).map(({ dataset, window }) => ({ dataset, window }));
    scoped.logger.info('Recuperação local finalizada', {
      scope, pendingRepairs, pendingHistory, durationMs: options.maxMinutes * MINUTE_MS - (deadlineAt - scoped.now().getTime()),
      storageBefore: stored, storageAfter: scoped.storage?.metrics?.(),
    });
    return pendingRepairs.length === 0 && pendingHistory === 0;
  } finally {
    await lock?.release();
  }
}
