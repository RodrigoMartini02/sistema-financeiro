import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { BRAZILIAN_STATES } from '../domains';
import type { CollectionJob } from './jobQueue';
import { DEFERRED_EXIT_CODE, DeferredJobError, PermanentJobError, SourceUnavailableJobError, type JobHandler, type JobHandlers } from './jobRunner';
import { SOURCE_UNAVAILABLE_EXIT_CODE } from './sourceErrors';
import { MunicipalSource, parseMunicipalSource } from './municipalSources';
import { PNCP_COVERAGE_SOURCE, SIGPUB_STATES, type CoverageUpdate } from './coverageMap';
import { brasiliaDate } from './dates';
import { JOB_LOG_DIR_ENV, jobLogFileName, tryOpenJobLog, withJobLogPath, type JobLogWriter } from './jobLogs';
import { QUEUE_LOCK_WAIT_MINUTES } from './lockWait';

// Tratadores que reaproveitam os comandos que já existem, cada tarefa num
// processo filho: uma falha ou vazamento de memória num portal não derruba o
// executor, e o supervisor pode encerrar só aquela tarefa.
//   PNCP_DIARIA        → daily-jobs --parte editais (incremental, avisos de prazo, varredura, histórico)
//   PNCP_CONTRATOS     → daily-jobs --parte contratos (contratos, federais e vencedores)
//   DIARIO_PUBLICACAO  → diaries --apply (lê os diários guardados no R2 e publica)
//   FONTE_MUNICIPAL    → tenders municipal-history (editais e contratos de um TCE)
//   DIARIO_COLETA      → scripts/diaries (baixa os diários de um ano de uma UF; o arquivador manda ao R2)

const COLLECTOR_DIRECTORY = __dirname;
/** Coletores de diários (node e PowerShell); gravam na pasta DIARY_WORK_DIR. */
export const DIARY_SCRIPTS_DIRECTORY = resolve(__dirname, '..', '..', 'scripts', 'diaries');
const POWERSHELL = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const DIARY_ARCHIVE_FILES_PER_JOB = 500;

/** Fontes de diário por motor de coleta. */
export const DIARY_COLLECTION_SOURCES = {
  sigpub: 'diario-sigpub',
  domSc: 'diario-dom-sc',
  archive: 'diario-arquivo-r2',
} as const;

/** Diários regionais (coletar-diarios-regionais.cjs): UF → fonte. */
export const REGIONAL_DIARY_SOURCES: Readonly<Record<string, string>> = {
  AC: 'diario-doe-ac',
  AP: 'diario-doe-ap',
  DF: 'diario-dodf',
  ES: 'diario-ioes',
  MA: 'diario-famem',
  MS: 'diario-assomasul',
  MT: 'diario-amm-mt',
  TO: 'diario-marianopolis',
};
const DEFAULT_TIMEOUT_MS = 6 * 60 * 60_000;
const DIARY_FILES_PER_JOB = 20;
/** Acervo de uma UF: lote maior, e a tarefa volta à fila (código 75) enquanto restar trabalho. */
const DIARY_BACKLOG_FILES_PER_JOB = 60;
/** Publicação do acervo antigo de cada UF (uma tarefa por UF e por mês, abaixo da publicação diária). */
export const DIARY_BACKLOG_SOURCE = 'diarios-r2-acervo';
const STDERR_TAIL = 2_000;
/**
 * Depois que o filho sai, espera o fim da saída (o evento close) por até esse prazo: as últimas linhas, as que
 * explicam uma queda, chegam depois do exit. Não espera para sempre: um neto pode segurar o tubo aberto.
 */
const OUTPUT_DRAIN_MS = 2_000;
/** Final da saída de erro guardado na mensagem; cabe na coluna erro (2.000) junto com o comando. */
const STDERR_IN_ERROR = 1_600;

/**
 * Erro do filho pelo código de saída: 75 é adiamento (trava ocupada, falta de recursos) e 69 é fonte fora do ar,
 * os dois sem gastar tentativa; os demais, falha.
 */
export function childExitError(command: ChildCommand, code: number | null, stderr: string): Error {
  const output = stderr.trim().slice(-STDERR_IN_ERROR);
  if (code === SOURCE_UNAVAILABLE_EXIT_CODE) {
    return new SourceUnavailableJobError(`${command.script} adiou trabalho (fonte fora do ar): ${output}`);
  }
  if (code === DEFERRED_EXIT_CODE) {
    return new DeferredJobError(`${command.script} adiou trabalho (trava ocupada ou falta de recursos): ${output}`);
  }
  return new Error(`${command.script} ${command.args.join(' ')} saiu com código ${code}: ${output}`);
}

export interface ChildCommand {
  /** collector: TypeScript do coletor (tsx); diary-node e diary-powershell: scripts/diaries. */
  program?: 'collector' | 'diary-node' | 'diary-powershell';
  script: string;
  args: string[];
}

/** Executável e argumentos do processo filho. */
export function childArgv(command: ChildCommand): [string, string[]] {
  switch (command.program ?? 'collector') {
    case 'diary-node':
      return [process.execPath, [join(DIARY_SCRIPTS_DIRECTORY, command.script), ...command.args]];
    case 'diary-powershell':
      return [POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(DIARY_SCRIPTS_DIRECTORY, command.script), ...command.args]];
    case 'collector':
      return [process.execPath, ['--require', require.resolve('tsx/cjs'), join(COLLECTOR_DIRECTORY, command.script), ...command.args]];
  }
}

function diaryCollectionCommand(source: string, state: string | undefined, year: number | undefined): ChildCommand {
  if (source === DIARY_COLLECTION_SOURCES.archive) {
    return {
      program: 'diary-node',
      script: 'arquivar-diarios-r2.cjs',
      // Os menores primeiro: um arquivo grande lento não impede os pequenos de subirem na mesma rodada.
      args: ['--apply', '--delete-local', '--smallest', '--workers', '3', '--max-files', String(DIARY_ARCHIVE_FILES_PER_JOB)],
    };
  }
  if (year === undefined) throw new PermanentJobError(`Coleta de diário sem ano: ${source}`);
  if (source === DIARY_COLLECTION_SOURCES.domSc) {
    return { program: 'diary-powershell', script: 'coletar-dom-sc.ps1', args: ['-Year', String(year)] };
  }
  if (source === DIARY_COLLECTION_SOURCES.sigpub && SIGPUB_STATES.some((uf) => uf === state)) {
    return { program: 'diary-node', script: 'coletar-sigpub.cjs', args: [String(year), state ?? ''] };
  }
  if (state && REGIONAL_DIARY_SOURCES[state] === source) {
    return { program: 'diary-node', script: 'coletar-diarios-regionais.cjs', args: [String(year), 'ano', state] };
  }
  throw new PermanentJobError(`Fonte de diário desconhecida: ${source} ${state ?? ''}`);
}

/** Comandos de cada tarefa (sem efeitos: o teste confere a tradução do recorte). */
export function jobCommands(job: Pick<CollectionJob, 'kind' | 'source' | 'slice'>): ChildCommand[] {
  const { slice } = job;
  switch (job.kind) {
    case 'PNCP_DIARIA':
    case 'PNCP_CONTRATOS':
      if (job.source !== PNCP_COVERAGE_SOURCE) throw new PermanentJobError(`Fonte inesperada para ${job.kind}: ${job.source}`);
      return [{ script: 'dailyRoutineCli.ts', args: ['--parte', job.kind === 'PNCP_DIARIA' ? 'editais' : 'contratos'] }];
    case 'DIARIO_PUBLICACAO': {
      if (slice.state && !BRAZILIAN_STATES.some((state) => state === slice.state)) {
        throw new PermanentJobError(`UF inválida: ${slice.state}`);
      }
      if (job.source === DIARY_BACKLOG_SOURCE) {
        if (!slice.state) throw new PermanentJobError('Acervo de diários sem UF.');
        return [{
          script: 'diaryArchiveCli.ts',
          args: ['--apply', '--drain', '--max-files', String(DIARY_BACKLOG_FILES_PER_JOB), '--state', slice.state],
        }];
      }
      const period = slice.year === undefined ? [] : ['--from', `${slice.year}-01-01`, '--to', `${slice.year}-12-31`];
      return [{
        script: 'diaryArchiveCli.ts',
        args: ['--apply', '--max-files', String(DIARY_FILES_PER_JOB), ...(slice.state ? ['--state', slice.state] : []), ...period],
      }];
    }
    case 'FONTE_MUNICIPAL': {
      const source = parseMunicipalSource(job.source);
      if (!source || !slice.municipality || slice.year === undefined) {
        throw new PermanentJobError(`Recorte municipal incompleto: ${job.source}`);
      }
      const window = [source, slice.municipality, slice.year, slice.agency].filter((part) => part !== undefined).join(':');
      const datasets = source === MunicipalSource.TceMaSacop ? ['notices'] : ['notices', 'contracts'];
      return datasets.map((dataset) => ({
        script: 'cli.ts',
        args: ['municipal-history', '--window', window, '--dataset', dataset, '--lock-wait-minutes', String(QUEUE_LOCK_WAIT_MINUTES)],
      }));
    }
    case 'DIARIO_COLETA':
      return [diaryCollectionCommand(job.source, slice.state, slice.year)];
  }
}

/** O que a tarefa concluída diz sobre o mapa: o município do recorte em dia com a fonte até o fim do ano (ou hoje). */
export function jobCoverage(job: Pick<CollectionJob, 'kind' | 'source' | 'slice'>, now: Date): Array<Omit<CoverageUpdate, 'now'>> {
  if (job.kind !== 'FONTE_MUNICIPAL' || !job.slice.municipality || job.slice.year === undefined) return [];
  const today = brasiliaDate(now);
  const yearEnd = `${job.slice.year}-12-31`;
  return [{
    source: job.source,
    municipalityCodes: [job.slice.municipality],
    status: 'EM_DIA',
    collectedThrough: yearEnd < today ? yearEnd : today,
  }];
}

export interface ChildRunOptions {
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  timeoutMs?: number;
  /** Chamado a cada linha de saída do filho: o progresso do filho conta como batimento. */
  onOutput?: () => void;
  /** Recebe toda a saída do filho (stdout e stderr), com o comando no início e o código de saída no fim. */
  log?: JobLogWriter;
}

/** Roda um comando do coletor com tsx; erro quando sai com código diferente de 0, estoura o prazo ou é cancelado. */
export function runChildCommand(command: ChildCommand, options: ChildRunOptions): Promise<void> {
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)]);
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const [executable, argv] = childArgv(command);
    const child = spawn(executable, argv, {
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    const startedAt = Date.now();
    const log = options.log;
    log?.write(`== ${new Date(startedAt).toISOString()} início (pid ${child.pid ?? '?'}): ${[command.script, ...command.args].join(' ')}\n`);
    const kill = () => child.kill('SIGKILL');
    signal.addEventListener('abort', kill, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      log?.write(chunk.toString('utf8'));
      options.onOutput?.();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      log?.write(text);
      stderr = (stderr + text).slice(-STDERR_TAIL);
      options.onOutput?.();
    });
    child.once('error', reject);
    child.once('exit', (code, exitSignal) => {
      signal.removeEventListener('abort', kill);
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        clearTimeout(drainTimer);
        log?.write(`\n== ${new Date().toISOString()} fim: código ${code ?? '-'} sinal ${exitSignal ?? '-'} em ${seconds} s\n`);
        if (signal.aborted) reject(new Error(`Tarefa interrompida: ${String((signal.reason as Error | undefined)?.message ?? signal.reason)}`));
        else if (code === 0) resolve();
        else reject(childExitError(command, code, stderr));
      };
      const drainTimer = setTimeout(settle, OUTPUT_DRAIN_MS);
      child.once('close', settle);
    });
  });
}

/**
 * Tratador que roda os comandos da tarefa em sequência; a saída do filho renova o batimento (no máximo 1 por minuto).
 * Com TENDERS_COLLECTOR_JOB_LOG_DIR, grava a saída inteira num arquivo por tarefa (jobLogs.ts); o caminho vai aos
 * detalhes da tarefa e ao início da mensagem de erro.
 */
export function childCommandHandler(
  env: NodeJS.ProcessEnv,
  run: typeof runChildCommand = runChildCommand,
  openLog: (directory: string, fileName: string) => (JobLogWriter & { path: string; close(): void }) | null = tryOpenJobLog,
): JobHandler {
  return async (job, context) => {
    let lastBeat = 0;
    const onOutput = () => {
      if (Date.now() - lastBeat < 60_000) return;
      lastBeat = Date.now();
      context.heartbeat().catch(() => undefined);
    };
    const commands = jobCommands(job);
    const logDirectory = env[JOB_LOG_DIR_ENV]?.trim();
    const log = (logDirectory ? openLog(logDirectory, jobLogFileName(job, new Date())) : null) ?? undefined;
    if (log) await context.heartbeat({ log: log.path }).catch(() => undefined);
    try {
      for (const command of commands) {
        await run(command, { env, signal: context.signal, onOutput, ...(log ? { log } : {}) });
      }
    } catch (error) {
      throw log ? withJobLogPath(error, log.path) : error;
    } finally {
      log?.close();
    }
    return {
      details: { commands: commands.map((command) => [command.script, ...command.args].join(' ')), ...(log ? { log: log.path } : {}) },
      coverage: jobCoverage(job, new Date()),
    };
  };
}

/** Tratadores do executor; a coleta de diários só entra com DIARY_WORK_DIR definida. */
export function childCommandHandlers(env: NodeJS.ProcessEnv): JobHandlers {
  const handler = childCommandHandler(env);
  return {
    PNCP_DIARIA: handler,
    PNCP_CONTRATOS: handler,
    DIARIO_PUBLICACAO: handler,
    FONTE_MUNICIPAL: handler,
    ...(env['DIARY_WORK_DIR']?.trim() ? { DIARIO_COLETA: handler } : {}),
  };
}
