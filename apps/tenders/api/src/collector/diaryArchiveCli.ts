import { parseArgs } from 'node:util';
import { loadEnvironment } from '../config/environment';
import { BRAZILIAN_STATES } from '../domains';
import { isValidCalendarDate } from './dates';
import { runDiaryArchives } from './diaryArchiveRuns';
import { DEFERRED_EXIT_CODE } from './jobRunner';
import { createCollectorRuntime } from './runtime';

/**
 * Código de saída: 1 quando algum original falhou; 75 (adiado) quando nada falhou mas algo ficou para depois
 * por trava ocupada ou falta de recursos, para a fila tentar de novo sem gastar tentativa; 0 nos demais casos.
 */
export function diaryExitCode(result: { failed: number; waitingLock?: boolean; waitingResources?: boolean } | undefined): number {
  if (!result) return 0;
  if (result.failed > 0) return 1;
  return result.waitingLock || result.waitingResources ? DEFERRED_EXIT_CODE : 0;
}

const usage = 'npm run diaries -- [--state UF] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--max-files N] [--apply] [--follow] [--retry-pending] [--ocr]';

export function diaryRunOptions(args: string[]) {
  const { values } = parseArgs({ args, options: {
    state: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, 'max-files': { type: 'string' },
    apply: { type: 'boolean' }, follow: { type: 'boolean' }, 'retry-pending': { type: 'boolean' }, ocr: { type: 'boolean' },
  } });
  const state = values.state?.toUpperCase();
  const maxFiles = Number(values['max-files'] ?? '5');
  if ((state && !BRAZILIAN_STATES.some((code) => code === state))
    || (values.from && !isValidCalendarDate(values.from)) || (values.to && !isValidCalendarDate(values.to))
    || (values.from && values.to && values.from > values.to) || !Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 50
    || (values.follow && !values.apply)) throw new Error(usage);
  return { state, from: values.from, to: values.to, maxFiles, apply: Boolean(values.apply), follow: Boolean(values.follow),
    retryPending: Boolean(values['retry-pending']), ocr: Boolean(values.ocr) };
}

async function main() {
  if (process.argv.includes('--help')) { console.log(usage); return; }
  const options = diaryRunOptions(process.argv.slice(2));
  if (process.env.DOTENV_CONFIG_PATH) loadEnvironment(process.env);
  const runtime = createCollectorRuntime(process.env);
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const result = await runDiaryArchives(runtime.context, options, controller.signal);
    const exitCode = diaryExitCode(result);
    if (exitCode !== 0) process.exitCode = exitCode;
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await runtime.close();
  }
}

if (require.main === module) main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Falha no processamento dos diários.');
  process.exitCode = 1;
});
