// Fila única da coleta (plano .plans/coleta-estruturada-licitacoes.md).
//   npm --prefix apps/tenders/api run queue -- <comando>
// Só lê arquivo de ambiente quando DOTENV_CONFIG_PATH está definido, como o
// coletor. Precisa da migration 0032 aplicada no banco.
import { statfs } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { loadEnvironment } from '../config/environment';
import { loadCollectorConfig } from './config';
import { coverageGapsByState, coverageSummary, plannedCoverageRows, seedCoverage } from './coverageMap';
import { createCollectorDatabase } from './database';
import { withDbRetry } from './dbRetry';
import { childBatchHandlers, childCommandHandlers, diaryDownloadSources } from './jobCommands';
import { JOB_LOG_DIR_ENV, pruneJobLogs } from './jobLogs';
import { historyYears, plannedCollectionJobs, withoutOpenMunicipalRounds } from './jobPlanner';
import { isUndefinedTableError, recordCollectionSourcePause, recordCollectionSourceResumed } from './collectionSourceState';
import { readTceRnUnits, tceRnWindows } from './tceRnSource';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import { collectionQueueSummary, enqueueCollectionJobs, openCollectionJobs, retryFailedCollectionJob, setCollectionSourcePaused } from './jobQueue';
import { DIARY_DOWNLOAD_MIN_FREE_DISK_BYTES, defaultRunnerLimits, runCollectionQueue, type RunnerEvent } from './jobRunner';
import { describeQueueProblem, QUEUE_NO_DEMAND_EXIT_CODE, queueHasDemand, readQueueDemand, superviseCollectionQueue } from './queueSupervisor';
import { errorMessage } from './logger';

export const QUEUE_USAGE = [
  'Uso: npm --prefix apps/tenders/api run queue -- <comando>',
  '  plan [--seed-coverage]       enfileira as tarefas do dia (e semeia o mapa de cobertura)',
  '  run [--max-parallel N] [--exit-when-idle]',
  '  supervise                    devolve tarefas travadas, pausa fontes que só falham; uma linha JSON por problema',
  '  demand                       se a fila tem trabalho (tarefa vencida ou dia sem plano): código 0; sem trabalho: 4',
  '  status                       fila por fonte e estado, e o mapa de cobertura',
  '  gaps                         municípios que dependem só do PNCP, por UF (sem banco)',
  '  pause --source FONTE | resume --source FONTE | retry --id N',
].join('\n');

const COMMANDS = ['plan', 'run', 'supervise', 'demand', 'status', 'gaps', 'pause', 'resume', 'retry'] as const;
type QueueCommand = (typeof COMMANDS)[number];

export interface QueueCliOptions {
  command: QueueCommand;
  seedCoverage: boolean;
  maxParallel?: number;
  exitWhenIdle: boolean;
  source?: string;
  id?: number;
}

export function parseQueueArgs(args: readonly string[]): QueueCliOptions {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      'seed-coverage': { type: 'boolean' },
      'max-parallel': { type: 'string' },
      'exit-when-idle': { type: 'boolean' },
      source: { type: 'string' },
      id: { type: 'string' },
    },
  });
  const command = COMMANDS.find((name) => name === positionals[0]);
  const maxParallel = values['max-parallel'] === undefined ? undefined : Number(values['max-parallel']);
  const id = values.id === undefined ? undefined : Number(values.id);
  if (!command || positionals.length !== 1
    || (maxParallel !== undefined && (!Number.isInteger(maxParallel) || maxParallel < 1 || maxParallel > 64))
    || ((command === 'pause' || command === 'resume') !== Boolean(values.source?.trim()))
    || ((command === 'retry') !== (id !== undefined && Number.isSafeInteger(id) && id > 0))) {
    throw new Error(QUEUE_USAGE);
  }
  return {
    command,
    seedCoverage: Boolean(values['seed-coverage']),
    exitWhenIdle: Boolean(values['exit-when-idle']),
    ...(maxParallel === undefined ? {} : { maxParallel }),
    ...(values.source ? { source: values.source.trim() } : {}),
    ...(id === undefined ? {} : { id }),
  };
}

const log = (msg: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), msg, ...data }));

function logEvent(event: RunnerEvent) {
  if (event.type === 'waiting') return;
  if (event.type === 'idle-wait') {
    log(event.reason === 'blocked'
      ? 'sem tarefa pronta: há tarefas de outro executor em execução; a rodada espera'
      : 'sem tarefa pronta: a próxima vence em breve; a rodada espera', { until: event.until });
    return;
  }
  if (event.type === 'source-unavailable') {
    console.error(JSON.stringify({
      level: 'warn', time: new Date().toISOString(), msg: `fonte ${event.job.source} fora do ar; a fonte espera até a próxima tentativa`,
      id: event.job.id, key: event.job.key, nextAttemptAt: event.nextAttemptAt, streak: event.streak, deferredJobs: event.deferredJobs,
      reason: event.reason.slice(-300),
    }));
    return;
  }
  if (event.type === 'disk-low') {
    const freeGb = Math.round((event.freeBytes / 1024 ** 3) * 100) / 100;
    const minGb = Math.round((event.minFreeBytes / 1024 ** 3) * 100) / 100;
    (event.low ? console.error : console.log)(JSON.stringify({
      level: event.low ? 'warn' : 'info', time: new Date().toISOString(),
      msg: event.low ? 'disco abaixo do mínimo: downloads de diários pausados até o arquivador liberar espaço' : 'disco acima do mínimo: downloads de diários liberados',
      freeGb, minGb,
    }));
    return;
  }
  if (event.type === 'disk-check-failed') {
    console.error(JSON.stringify({ level: 'warn', time: new Date().toISOString(), msg: 'não foi possível medir o disco; downloads de diários seguem sem o freio', error: event.error }));
    return;
  }
  if (event.type === 'replanned') {
    log('novo dia: fila replanejada', { day: event.day });
    return;
  }
  if (event.type === 'replan-failed') {
    console.error(JSON.stringify({ level: 'warn', time: new Date().toISOString(), msg: 'novo dia: o plano falhou; o executor tenta de novo',
      day: event.day, error: event.error }));
    return;
  }
  if (event.type === 'db-unavailable') {
    console.error(JSON.stringify({
      level: 'warn', time: new Date().toISOString(), msg: 'banco indisponível; o executor tenta de novo',
      since: event.since, error: event.error, ...(event.jobId === undefined ? {} : { id: event.jobId }),
    }));
    return;
  }
  const { job } = event;
  log(`tarefa ${event.type}`, {
    id: job.id, key: job.key, attempts: job.attempts,
    ...(event.type === 'failed' ? { error: event.error, willRetry: event.willRetry } : {}),
    ...(event.type === 'deferred' ? { reason: event.reason, nextAttemptAt: event.nextAttemptAt } : {}),
  });
}

/** Enfileira o plano do dia (repetir é seguro: chaves repetidas são ignoradas). */
async function planQueue(db: ReturnType<typeof createCollectorDatabase>['db'], now: Date, seedCoverageRows: boolean) {
  // O cadastro do TCE-RN dá as unidades de cada município; fora do ar, o resto do plano segue.
  const rnWindows = await readTceRnUnits()
    .then((units) => tceRnWindows(units, historyYears(now), IBGE_MUNICIPALITIES))
    .catch((error: unknown) => {
      log('cadastro do TCE-RN indisponível; o TCE-RN fica para o próximo plano', { error: errorMessage(error) });
      return [];
    });
  // A cobertura só acrescenta o que falta.
  const onRetry = (error: unknown, attempt: number) => log('banco indisponível; o plano tenta de novo', { attempt, error: errorMessage(error) });
  // A rodada semanal de uma janela com outra rodada ainda aberta fica para depois (as duas no mesmo lote gastariam
  // tentativas juntas).
  const open = await withDbRetry(() => openCollectionJobs(db, 'FONTE_MUNICIPAL'), { onRetry });
  const { jobs, skippedOpenRounds } = withoutOpenMunicipalRounds(plannedCollectionJobs(now, undefined, rnWindows), open);
  const added = await withDbRetry(() => enqueueCollectionJobs(db, jobs), { onRetry });
  const seeded = seedCoverageRows ? await withDbRetry(() => seedCoverage(db, plannedCoverageRows()), { onRetry }) : 0;
  log('fila planejada', { added, skippedOpenRounds, ...(seedCoverageRows ? { coverageRows: seeded } : {}) });
}

async function main() {
  if (process.argv.includes('--help')) {
    console.log(QUEUE_USAGE);
    return;
  }
  const options = parseQueueArgs(process.argv.slice(2));
  if (options.command === 'gaps') {
    for (const gap of coverageGapsByState()) {
      console.log(JSON.stringify({ state: gap.state, municipalities: gap.municipalities, withLocalSource: gap.withLocalSource, onlyPncp: gap.onlyPncp.length }));
    }
    return;
  }
  if (process.env['DOTENV_CONFIG_PATH']) loadEnvironment(process.env);
  const config = loadCollectorConfig(process.env);
  const { pool, db } = createCollectorDatabase(config.databaseUrl);
  const controller = new AbortController();
  const stop = () => controller.abort(new Error('Executor encerrado.'));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const now = new Date();
    switch (options.command) {
      case 'plan':
        await planQueue(db, now, Boolean(options.seedCoverage));
        break;
      case 'run': {
        const logDirectory = process.env[JOB_LOG_DIR_ENV]?.trim();
        if (logDirectory) {
          try {
            log('logs de tarefa', { directory: logDirectory, removed: pruneJobLogs(logDirectory, now) });
          } catch (error) {
            log('não foi possível limpar os logs de tarefa', { directory: logDirectory, error: errorMessage(error) });
          }
        }
        const limits = defaultRunnerLimits();
        const summary = await runCollectionQueue({
          db,
          handlers: childCommandHandlers(process.env),
          batchHandlers: childBatchHandlers(process.env),
          worker: `${hostname()}-${process.pid}`,
          limits: options.maxParallel ? { ...limits, maxParallel: options.maxParallel } : limits,
          signal: controller.signal,
          exitWhenIdle: options.exitWhenIdle,
          onNewDay: () => planQueue(db, new Date(), false),
          diskGuard: {
            // A pasta dos diários é onde os downloads se acumulam; sem ela, o disco do temporário.
            freeBytes: async () => {
              const disk = await statfs(process.env['DIARY_WORK_DIR']?.trim() || tmpdir());
              return disk.bavail * disk.bsize;
            },
            minFreeBytes: DIARY_DOWNLOAD_MIN_FREE_DISK_BYTES,
            sources: diaryDownloadSources(),
          },
          onEvent: logEvent,
        });
        log('executor encerrado', { ...summary });
        if (summary.failed > 0) process.exitCode = 1;
        break;
      }
      case 'supervise': {
        const problems = await superviseCollectionQueue(db, { now, repair: true });
        for (const problem of problems) {
          console.log(JSON.stringify({ level: 'warn', time: now.toISOString(), msg: describeQueueProblem(problem), problem }));
        }
        if (problems.length > 0) process.exitCode = 3;
        break;
      }
      case 'demand': {
        const demand = await readQueueDemand(db, now);
        const pending = queueHasDemand(demand);
        log('demanda da fila', { due: demand.dueJobs, todayPlanned: demand.todayPlanned, pending });
        if (!pending) process.exitCode = QUEUE_NO_DEMAND_EXIT_CODE;
        break;
      }
      case 'status':
        for (const row of await collectionQueueSummary(db)) console.log(JSON.stringify({ queue: row }));
        for (const row of await coverageSummary(db)) console.log(JSON.stringify({ coverage: row }));
        break;
      case 'pause':
      case 'resume': {
        const source = options.source ?? '';
        const paused = options.command === 'pause';
        const jobs = await setCollectionSourcePaused(db, source, paused, now);
        // A pausa à mão não volta sozinha; a retomada à mão limpa o teste do supervisor.
        const state = await (paused
          ? recordCollectionSourcePause(db, source, { origin: 'manual', pausedAt: now.toISOString(), nextCanaryAt: null }, now)
          : recordCollectionSourceResumed(db, source, now))
          .then(() => 'gravado')
          .catch((error: unknown) => {
            if (isUndefinedTableError(error)) return 'sem a migration 0042';
            throw error;
          });
        log(`fonte ${paused ? 'pausada' : 'retomada'}`, { source, jobs, state });
        break;
      }
      case 'retry':
        log('tarefa recolocada na fila', { id: options.id, retried: await retryFailedCollectionJob(db, options.id ?? 0, now) });
        break;
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(JSON.stringify({ level: 'error', time: new Date().toISOString(), msg: 'A fila de coleta parou com erro', error: errorMessage(error) }));
    process.exitCode = 1;
  });
}
