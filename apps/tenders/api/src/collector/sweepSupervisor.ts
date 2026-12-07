import { fork, type ChildProcess } from 'node:child_process';
import { failSupervisedSweep, SWEEP_HEARTBEAT_EXPIRY_MS, SWEEP_TIMEOUT_MS } from './repository';
import type { CollectorContext } from './runs';

interface SweepWorkerExit {
  code: number | null;
  runId: number | null;
  failure: string | null;
}

export function monitorSweepWorker(child: ChildProcess, deadlineAt: number, heartbeatExpiryMs: number): Promise<SweepWorkerExit> {
  let runId: number | null = null;
  let failure: string | null = null;
  const stop = (reason: string) => {
    if (failure !== null) return;
    failure = reason;
    child.kill('SIGKILL');
  };
  const deadline = setTimeout(() => stop('A varredura excedeu o prazo da execução.'), Math.max(0, deadlineAt - Date.now()));
  const missingHeartbeat = () => stop('A varredura ficou sem heartbeat.');
  const heartbeat = setTimeout(missingHeartbeat, heartbeatExpiryMs);
  return new Promise<SweepWorkerExit>((resolve, reject) => {
    child.on('message', (message: unknown) => {
      if (typeof message !== 'object' || message === null || !('runId' in message)
        || typeof message.runId !== 'number' || !Number.isSafeInteger(message.runId) || message.runId < 1) return;
      if (runId !== null && runId !== message.runId) return;
      runId = message.runId;
      heartbeat.refresh();
    });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, runId, failure }));
  }).finally(() => {
    clearTimeout(deadline);
    clearTimeout(heartbeat);
  });
}

export async function runSupervisedSweep(
  context: CollectorContext, env: NodeJS.ProcessEnv, budgetDeadline: number,
): Promise<'success' | 'skipped'> {
  const deadlineAt = Math.min(budgetDeadline, Date.now() + SWEEP_TIMEOUT_MS);
  if (deadlineAt <= Date.now()) throw new Error('Prazo esgotado antes de iniciar a varredura.');
  const worker = fork(require.resolve('./sweepWorker'), [String(deadlineAt)], {
    env,
    execArgv: ['--require', require.resolve('tsx/cjs')],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    windowsHide: true,
  });
  const result = await monitorSweepWorker(worker, deadlineAt, SWEEP_HEARTBEAT_EXPIRY_MS);
  if (!result.failure && result.code === 0) return 'success';
  if (!result.failure && result.code === 2) return 'skipped';
  const error = result.failure ?? 'O processo da varredura terminou com erro.';
  if (result.runId !== null) await failSupervisedSweep(context.db, result.runId, error);
  throw new Error(error);
}
