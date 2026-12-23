import { brasiliaDate } from './dates';
import { retryUntilAvailable, waitForCollectorLock, type LockWaitOptions } from './lockWait';
import { refreshDueMunicipalRecords } from './municipalRecordRuns';
import { municipalHistoryWork, runMunicipalHistory, type SharedContractStore } from './municipalRuns';
import { MunicipalSource, municipalWindowKey, type MunicipalWindow } from './municipalSources';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { RunContractStore } from './runContractStore';
import { COLLECTOR_LOCK_BUSY, openRunRecord, type CollectorContext, type OpenRunRecord, type RunOutcome } from './runs';
import { stoppedBySourceOutage } from './sourceErrors';
import { errorMessage } from './logger';
import { MUNICIPAL_BATCH_MAX_WINDOWS, MunicipalBatchResult, type MunicipalBatchOutcome } from './municipalBatchProtocol';

// Lote de municípios de uma fonte municipal (plano .plans/trava-de-contratos-e-lote-dos-tces.md, fase 2). Cada
// município guarda as próprias execuções (editais e contratos, com o progresso de sempre), mas os contratos de todos
// vão para uma cópia de trabalho do armazém e saem numa publicação só: publicar o armazém custa de 75 s a 4 min e
// dezenas de MB por vez, mesmo para um contrato.

export { MUNICIPAL_BATCH_LINE, MUNICIPAL_BATCH_MAX_WINDOWS } from './municipalBatchProtocol';

export interface MunicipalBatchOptions {
  /** Espera por cada trava antes de adiar (0: uma tentativa). */
  lockWait: Omit<LockWaitOptions, 'onWait'>;
  deadlineAt?: number;
  onLockWait?: (dataset: 'notices' | 'contracts', waitedMs: number) => void;
}

/** A régua do `municipal-history` (cli.ts): 75 trava ocupada, 69 fonte fora do ar, 1 falha ou leitura incompleta. */
export function classifyMunicipalOutcome(outcome: RunOutcome): { result: MunicipalBatchResult; reason?: string } {
  if (outcome.skipped) {
    return outcome.reason === COLLECTOR_LOCK_BUSY
      ? { result: MunicipalBatchResult.Deferred, reason: 'trava ocupada' }
      : { result: MunicipalBatchResult.Failed, reason: outcome.reason };
  }
  if (stoppedBySourceOutage(outcome.details)) return { result: MunicipalBatchResult.SourceUnavailable, reason: 'fonte fora do ar' };
  if (outcome.status === 'FALHA' || outcome.details['completed'] !== true) {
    return { result: MunicipalBatchResult.Failed, reason: `execução ${outcome.runId} terminou ${outcome.status} sem concluir a leitura` };
  }
  return { result: MunicipalBatchResult.Completed };
}

/** Janelas do lote: de 1 ao teto, todas da mesma fonte e sem repetidas. */
export function assertMunicipalBatch(windows: readonly MunicipalWindow[]): void {
  if (windows.length === 0 || windows.length > MUNICIPAL_BATCH_MAX_WINDOWS) {
    throw new Error(`O lote aceita de 1 a ${MUNICIPAL_BATCH_MAX_WINDOWS} municípios.`);
  }
  if (new Set(windows.map((window) => window.source)).size > 1) throw new Error('Todos os municípios do lote devem ser da mesma fonte.');
  if (new Set(windows.map(municipalWindowKey)).size !== windows.length) throw new Error('Município repetido no lote.');
}

/** Editais de cada município e depois os contratos de todos numa publicação; um resultado por município, na ordem. */
export async function runMunicipalBatch(
  context: CollectorContext,
  windows: readonly MunicipalWindow[],
  options: MunicipalBatchOptions,
): Promise<MunicipalBatchOutcome[]> {
  assertMunicipalBatch(windows);
  const deadlineAt = options.deadlineAt ?? Number.POSITIVE_INFINITY;
  const outcomes = new Map<string, MunicipalBatchOutcome>(windows.map((window) => [municipalWindowKey(window), {
    window: municipalWindowKey(window), result: MunicipalBatchResult.Failed, reason: 'não processado', runIds: [],
  }]));
  const outcomeOf = (window: MunicipalWindow) => outcomes.get(municipalWindowKey(window))!;
  const settle = (window: MunicipalWindow, result: MunicipalBatchResult, reason?: string) => {
    const outcome = outcomeOf(window);
    outcome.result = result;
    if (reason === undefined) delete outcome.reason;
    else outcome.reason = reason;
  };

  // Editais: um município por vez, cada um na sua execução e com a espera pela trava de editais.
  const withContracts: MunicipalWindow[] = [];
  let sourceDown = false;
  for (const window of windows) {
    if (sourceDown) {
      settle(window, MunicipalBatchResult.SourceUnavailable, 'fonte fora do ar em outro município do lote');
      continue;
    }
    const notices = await waitForCollectorLock(() => runMunicipalHistory(context, window, 'notices', deadlineAt), {
      ...options.lockWait,
      onWait: (waitedMs) => options.onLockWait?.('notices', waitedMs),
    });
    if (!notices.skipped) outcomeOf(window).runIds.push(notices.runId);
    const { result, reason } = classifyMunicipalOutcome(notices);
    if (result === MunicipalBatchResult.SourceUnavailable) sourceDown = true;
    if (result !== MunicipalBatchResult.Completed) {
      settle(window, result, `editais: ${reason}`);
      continue;
    }
    if (window.source === MunicipalSource.TceMaSacop) settle(window, MunicipalBatchResult.Completed);
    else withContracts.push(window);
  }
  if (withContracts.length > 0) await collectContractsBatch(context, withContracts, deadlineAt, options, outcomeOf, settle);
  return windows.map(outcomeOf);
}

async function collectContractsBatch(
  context: CollectorContext,
  windows: readonly MunicipalWindow[],
  deadlineAt: number,
  options: MunicipalBatchOptions,
  outcomeOf: (window: MunicipalWindow) => MunicipalBatchOutcome,
  settle: (window: MunicipalWindow, result: MunicipalBatchResult, reason?: string) => void,
): Promise<void> {
  const lock = await retryUntilAvailable(() => tryAcquireCollectorLock(context.pool, COLLECTOR_LOCK_KEYS.contracts), {
    ...options.lockWait,
    onWait: (waitedMs) => options.onLockWait?.('contracts', waitedMs),
  });
  if (!lock) {
    context.logger.warn('Lote não iniciado: trava de contratos ocupada', { windows: windows.length });
    for (const window of windows) settle(window, MunicipalBatchResult.Deferred, 'contratos: trava ocupada');
    return;
  }

  let batch: OpenRunRecord | undefined;
  let store: RunContractStore | undefined;
  let batchError: unknown;
  // Janelas lidas por inteiro, com a execução aberta até a publicação do armazém comum.
  const pending: Array<{ window: MunicipalWindow; record: OpenRunRecord; completion: () => Promise<void>; closed: boolean }> = [];
  const closePending = async (entry: (typeof pending)[number], error?: unknown, reason?: string) => {
    if (entry.closed) return;
    entry.closed = true;
    const outcome = await entry.record.close(error);
    outcomeOf(entry.window).runIds.push(entry.record.runId);
    const classified = classifyMunicipalOutcome(outcome);
    settle(entry.window, classified.result, classified.reason === undefined ? undefined : `contratos: ${reason ?? classified.reason}`);
  };
  try {
    const record = await openRunRecord(context, 'MANUAL', () => 0);
    batch = record;
    Object.assign(record.tally.details, {
      operation: 'municipal-batch',
      dataset: 'contracts',
      source: windows[0]!.source,
      windows: windows.map(municipalWindowKey),
    });
    const shared: SharedContractStore = {
      get: async () => (store ??= await RunContractStore.open(context, record.tally, record.runId, brasiliaDate(context.now()))),
    };

    // Limite da rodada (tempo, disco, cópia local) ou fonte fora do ar: as janelas restantes nem começam.
    let stop: { result: MunicipalBatchResult; reason: string } | null = null;
    for (const window of windows) {
      if (stop) {
        settle(window, stop.result, stop.reason);
        continue;
      }
      const work = municipalHistoryWork(context, window, 'contracts', deadlineAt, undefined, shared);
      const windowRecord = await openRunRecord(context, 'MANUAL', work.requestCount);
      try {
        await work.run(windowRecord.tally, windowRecord.archive, windowRecord.runId);
      } catch (error) {
        const outcome = await windowRecord.close(error);
        outcomeOf(window).runIds.push(windowRecord.runId);
        const { result, reason } = classifyMunicipalOutcome(outcome);
        settle(window, result, `contratos: ${reason}`);
        if (result === MunicipalBatchResult.SourceUnavailable) {
          stop = { result, reason: 'fonte fora do ar em outro município do lote' };
        }
        continue;
      }
      const completion = work.pendingCompletion();
      if (!completion) {
        // Parou num limite antes do fim: nada do lote é publicado (como a janela sozinha, que não publicava).
        await windowRecord.close();
        outcomeOf(window).runIds.push(windowRecord.runId);
        settle(window, MunicipalBatchResult.Deferred, 'contratos: limite da rodada');
        stop = { result: MunicipalBatchResult.Deferred, reason: 'contratos: o lote parou num limite antes de publicar' };
        for (const entry of pending) await closePending(entry, undefined, 'o lote parou num limite antes de publicar');
        for (const entry of pending) settle(entry.window, MunicipalBatchResult.Deferred, 'contratos: o lote parou num limite antes de publicar');
        pending.length = 0;
        continue;
      }
      pending.push({ window, record: windowRecord, completion, closed: false });
    }
    if (pending.length === 0) return;

    try {
      if (store) {
        await store.publish(record.archive, async () => {
          for (const entry of pending) await entry.completion();
        });
      } else {
        for (const entry of pending) await entry.completion();
      }
    } catch (error) {
      for (const entry of pending) await closePending(entry, error);
      throw error;
    }
    if (store) await refreshDueMunicipalRecords(context, store.writer, record.tally, deadlineAt);
    for (const entry of pending) await closePending(entry);
  } catch (error) {
    batchError = error;
    for (const entry of pending) await closePending(entry, error).catch(() => undefined);
    for (const window of windows) {
      const outcome = outcomeOf(window);
      if (outcome.reason === 'não processado') settle(window, MunicipalBatchResult.Failed, `contratos: ${errorMessage(error)}`);
    }
  } finally {
    try {
      await batch?.close(batchError);
    } finally {
      try {
        await store?.close();
      } finally {
        await lock.release();
      }
    }
  }
}
