import { closeSync, mkdirSync, openSync, readdirSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { CollectionJob } from './jobQueue';
import { brasiliaDateTime } from './dates';

// Log completo de cada tarefa da fila (plano .plans/separar-contratos-pncp-e-log-das-tarefas.md): a saída inteira
// do processo filho, que antes era descartada (só o fim do stderr ia para o erro). Só existe com a pasta definida
// em TENDERS_COLLECTOR_JOB_LOG_DIR (o script do PC define); sem ela, nada é gravado.
// A gravação é síncrona: se o executor cair, o que o filho já mandou está no arquivo.

export const JOB_LOG_DIR_ENV = 'TENDERS_COLLECTOR_JOB_LOG_DIR';
/** Passando disso, o arquivo vira .1.log e um novo começa: ficam sempre os últimos 32 a 64 MB, onde está a queda. */
export const JOB_LOG_ROTATE_BYTES = 32 * 1024 ** 2;
/** Logs mais antigos que isso são apagados ao iniciar a fila. */
export const JOB_LOG_RETENTION_MS = 14 * 86_400_000;
const LOG_EXTENSION = '.log';

/** Quem recebe a saída do filho (o arquivo, ou um dublê nos testes). */
export interface JobLogWriter {
  write(text: string): void;
}

/** AAAAMMDD-HHmmss-<id>-<tipo>-t<tentativa>.log, na hora de Brasília: ordena por data no explorador. */
export function jobLogFileName(job: Pick<CollectionJob, 'id' | 'kind' | 'attempts'>, startedAt: Date): string {
  const stamp = brasiliaDateTime(startedAt).replace(/-|:/g, '').replace('T', '-');
  return `${stamp}-${job.id}-${job.kind}-t${job.attempts}${LOG_EXTENSION}`;
}

export class JobLogFile implements JobLogWriter {
  private fd: number | null;
  private bytes = 0;

  private constructor(readonly path: string, private readonly rotateBytes: number) {
    this.fd = openSync(path, 'a');
  }

  /** Abre (cria a pasta se preciso) o log da tarefa. */
  static open(directory: string, fileName: string, rotateBytes = JOB_LOG_ROTATE_BYTES): JobLogFile {
    mkdirSync(directory, { recursive: true });
    return new JobLogFile(join(directory, fileName), rotateBytes);
  }

  /** Um erro de disco desliga o log desta tarefa em vez de derrubar o executor (a saída vem num evento do filho). */
  write(text: string): void {
    if (this.fd === null || text.length === 0) return;
    try {
      const buffer = Buffer.from(text, 'utf8');
      if (this.bytes > 0 && this.bytes + buffer.length > this.rotateBytes) this.rotate();
      if (this.fd === null) return;
      writeSync(this.fd, buffer);
      this.bytes += buffer.length;
    } catch {
      this.close();
    }
  }

  close(): void {
    if (this.fd === null) return;
    const fd = this.fd;
    this.fd = null;
    try {
      closeSync(fd);
    } catch {
      // Já fechado ou disco indisponível: nada mais a gravar.
    }
  }

  private rotate(): void {
    if (this.fd === null) return;
    closeSync(this.fd);
    this.fd = null;
    renameSync(this.path, this.path.slice(0, -LOG_EXTENSION.length) + '.1' + LOG_EXTENSION);
    this.fd = openSync(this.path, 'a');
    this.bytes = 0;
  }
}

/** Abre o log ou devolve null: sem log a tarefa roda igual, sem gastar tentativa por causa do disco. */
export function tryOpenJobLog(directory: string, fileName: string): JobLogFile | null {
  try {
    return JobLogFile.open(directory, fileName);
  } catch {
    return null;
  }
}

/** Apaga os logs de tarefa mais antigos que a retenção; devolve quantos apagou. Pasta ausente não é erro. */
export function pruneJobLogs(directory: string, now: Date, retentionMs = JOB_LOG_RETENTION_MS): number {
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  let removed = 0;
  for (const name of names) {
    if (!name.endsWith(LOG_EXTENSION)) continue;
    const path = join(directory, name);
    const stats = statSync(path);
    if (!stats.isFile() || now.getTime() - stats.mtimeMs <= retentionMs) continue;
    unlinkSync(path);
    removed += 1;
  }
  return removed;
}

/** Junta o caminho do log ao início da mensagem do erro (o fim é cortado na coluna erro), mantendo a classe. */
export function withJobLogPath(error: unknown, path: string): unknown {
  if (error instanceof Error) {
    error.message = `log: ${path} | ${error.message}`;
    return error;
  }
  return new Error(`log: ${path} | ${String(error)}`);
}
