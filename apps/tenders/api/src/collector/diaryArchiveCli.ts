import { parseArgs } from 'node:util';
import { loadEnvironment } from '../config/environment';
import { BRAZILIAN_STATES } from '../domains';
import { isValidCalendarDate } from './dates';
import { runDiaryArchives } from './diaryArchiveRuns';
import { DEFERRED_EXIT_CODE } from './jobRunner';
import { createCollectorRuntime } from './runtime';

export interface DiaryRunResult {
  started?: number;
  completed?: number;
  linked?: number;
  failed: number;
  waitingLock?: boolean;
  waitingResources?: boolean;
}

/** Maior lote aceito por execução. */
export const MAX_DIARY_FILES = 100;

/**
 * Código de saída para a fila:
 * - acervo (`drain`): 75 enquanto o lote encheu ou faltou recurso, para a tarefa voltar sem gastar tentativa
 *   (1 só se todos os originais do lote falharam);
 * - 1 quando algum original falhou;
 * - 75 quando nada avançou por trava ocupada ou falta de recursos;
 * - 0 nos demais casos (inclusive quando avançou e alguns atos esperam uma trava: voltam na próxima passada).
 */
export function diaryExitCode(result: DiaryRunResult | undefined, options: { drain?: boolean; maxFiles?: number } = {}): number {
  if (!result) return 0;
  const started = result.started ?? 0;
  if (options.drain && (started >= (options.maxFiles ?? Infinity) || result.waitingResources)) {
    return started > 0 && result.failed >= started ? 1 : DEFERRED_EXIT_CODE;
  }
  if (result.failed > 0) return 1;
  const advanced = (result.linked ?? 0) > 0 || (result.completed ?? 0) > 0;
  return (result.waitingLock || result.waitingResources) && !advanced ? DEFERRED_EXIT_CODE : 0;
}

const usage = 'npm run diaries -- [--state UF] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--max-files N] [--apply] [--follow] [--retry-pending] [--ocr] [--drain]';

export function diaryRunOptions(args: string[]) {
  const { values } = parseArgs({ args, options: {
    state: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, 'max-files': { type: 'string' },
    apply: { type: 'boolean' }, follow: { type: 'boolean' }, 'retry-pending': { type: 'boolean' }, ocr: { type: 'boolean' },
    drain: { type: 'boolean' },
  } });
  const state = values.state?.toUpperCase();
  const maxFiles = Number(values['max-files'] ?? '5');
  if ((state && !BRAZILIAN_STATES.some((code) => code === state))
    || (values.from && !isValidCalendarDate(values.from)) || (values.to && !isValidCalendarDate(values.to))
    || (values.from && values.to && values.from > values.to) || !Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > MAX_DIARY_FILES
    || (values.follow && !values.apply) || (values.drain && (!values.apply || values.follow))) throw new Error(usage);
  return { state, from: values.from, to: values.to, maxFiles, apply: Boolean(values.apply), follow: Boolean(values.follow),
    retryPending: Boolean(values['retry-pending']), ocr: Boolean(values.ocr), drain: Boolean(values.drain) };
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
    const exitCode = diaryExitCode(result, options);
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
