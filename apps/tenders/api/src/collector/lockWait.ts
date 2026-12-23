import { setTimeout as delay } from 'node:timers/promises';
import { COLLECTOR_LOCK_BUSY, type RunOutcome } from './runs';

// Espera curta pela trava do banco (plano .plans/trava-de-contratos-e-lote-dos-tces.md). Na fila, um TCE que pega a
// trava ocupada por uma publicação de diários (que a segura por poucos minutos) espera por ela em vez de voltar à fila
// 15 min depois e coletar de novo o que já tinha feito.

/** Intervalo entre as tentativas de pegar a trava. */
export const LOCK_WAIT_POLL_MS = 15_000;
/** Teto aceito em --lock-wait-minutes. */
export const MAX_LOCK_WAIT_MINUTES = 60;

export interface LockWaitOptions {
  /** Espera máxima; 0 tenta uma vez só (o comportamento antigo). */
  maxMs: number;
  intervalMs?: number;
  now?: () => number;
  pause?: (ms: number) => Promise<unknown>;
  /** Chamado no máximo uma vez por minuto enquanto espera. */
  onWait?: (waitedMs: number) => void;
}

/** Tenta `attempt` até ela devolver algo (não nulo) ou acabar a espera; nulo quando a espera acabou. */
export async function retryUntilAvailable<T>(attempt: () => Promise<T | null>, options: LockWaitOptions): Promise<T | null> {
  const now = options.now ?? Date.now;
  const intervalMs = options.intervalMs ?? LOCK_WAIT_POLL_MS;
  const pause = options.pause ?? ((ms: number) => delay(ms));
  const startedAt = now();
  let reportedAt = startedAt;
  for (;;) {
    const value = await attempt();
    if (value !== null) return value;
    const current = now();
    if (current + intervalMs > startedAt + options.maxMs) return null;
    if (current - reportedAt >= 60_000) {
      reportedAt = current;
      options.onWait?.(current - startedAt);
    }
    await pause(intervalMs);
  }
}

/** Roda `run` e, enquanto ela for pulada por trava ocupada, tenta de novo a cada intervalo, até a espera máxima. */
export async function waitForCollectorLock(run: () => Promise<RunOutcome>, options: LockWaitOptions): Promise<RunOutcome> {
  let last: RunOutcome | null = null;
  const outcome = await retryUntilAvailable(async () => {
    last = await run();
    return last.skipped && last.reason === COLLECTOR_LOCK_BUSY ? null : last;
  }, options);
  return outcome ?? last!;
}
