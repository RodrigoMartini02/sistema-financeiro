import { errorMessage } from './logger';
import { runSweep } from './runs';
import { createCollectorRuntime } from './runtime';

async function run(): Promise<void> {
  const deadlineAt = Number(process.argv[2]);
  if (!process.send || !Number.isSafeInteger(deadlineAt) || deadlineAt <= Date.now()) {
    throw new Error('Varredura sem supervisor ou prazo válido.');
  }
  const orphan = () => process.exit(1);
  process.once('disconnect', orphan);
  const { context, close } = createCollectorRuntime(process.env);
  try {
    const result = await runSweep(context, deadlineAt, (runId) => {
      process.send?.({ runId }, (error) => {
        if (error) orphan();
      });
    });
    process.exitCode = result.skipped ? 2 : result.status === 'FALHA' ? 1 : 0;
  } finally {
    await close();
    process.removeListener('disconnect', orphan);
    if (process.connected) process.disconnect?.();
  }
}

if (require.main === module) {
  run().catch((error: unknown) => {
    console.error(JSON.stringify({ level: 'error', msg: 'O processo da varredura falhou', error: errorMessage(error) }));
    process.exitCode = 1;
    if (process.connected) process.disconnect?.();
  });
}
