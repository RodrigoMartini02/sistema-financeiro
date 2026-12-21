import { setTimeout as delay } from 'node:timers/promises';

// Quedas passageiras do banco (o Postgres do Render derruba conexões de vez em
// quando): a fila tenta de novo em vez de parar. Só os erros de conexão são
// repetidos; erro de consulta, permissão ou dado sobe na hora.

const TRANSIENT_CODES = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'EPIPE', 'ENOTFOUND', 'EAI_AGAIN',
  // Classe 08 (conexão) e o servidor desligando ou reiniciando.
  '08000', '08001', '08003', '08004', '08006', '57P01', '57P02', '57P03',
]);
const TRANSIENT_MESSAGES = [
  /connection terminated/i,
  /timeout exceeded when trying to connect/i,
  /connection timeout/i,
  /client has encountered a connection error/i,
  /server closed the connection unexpectedly/i,
];

/** Erro de conexão em qualquer ponto da cadeia de causas (o Drizzle guarda o erro do pg em cause). */
export function isTransientDbError(error: unknown): boolean {
  for (let current: unknown = error, depth = 0; current && depth < 5; depth += 1) {
    if (typeof current !== 'object') return false;
    const { code, message, cause } = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof code === 'string' && TRANSIENT_CODES.has(code)) return true;
    if (typeof message === 'string' && TRANSIENT_MESSAGES.some((pattern) => pattern.test(message))) return true;
    current = cause;
  }
  return false;
}

/** Esperas entre as tentativas: 2 s, 5 s, 15 s, 30 s e 60 s (cerca de 2 minutos no total). */
export const DB_RETRY_DELAYS_MS: readonly number[] = [2_000, 5_000, 15_000, 30_000, 60_000];

export interface DbRetryOptions {
  delaysMs?: readonly number[];
  signal?: AbortSignal;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onRetry?: (error: unknown, attempt: number) => void;
}

const defaultSleep = (ms: number, signal?: AbortSignal) => delay(ms, undefined, { signal });

/** Roda a operação; em queda de conexão, tenta de novo com as esperas. Outros erros sobem na hora. */
export async function withDbRetry<T>(operation: () => Promise<T>, options: DbRetryOptions = {}): Promise<T> {
  const delays = options.delaysMs ?? DB_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isTransientDbError(error) || attempt >= delays.length || options.signal?.aborted) throw error;
      options.onRetry?.(error, attempt + 1);
      await sleep(delays[attempt]!, options.signal);
    }
  }
}

/** Tempo seguido sem banco que o executor tolera antes de desistir. */
export const MAX_DB_OUTAGE_MS = 10 * 60_000;

/** Durante uma queda: continua tentando até o limite; depois desiste. */
export function outageDecision(firstFailureAt: Date, now: Date, maxOutageMs: number = MAX_DB_OUTAGE_MS): 'retry' | 'give-up' {
  return now.getTime() - firstFailureAt.getTime() >= maxOutageMs ? 'give-up' : 'retry';
}

/** Marca nos detalhes da execução que ela caiu por queda de conexão do banco (a rotina diária repete a etapa). */
export const DB_DROP_DETAIL = 'databaseDropped';

export function markDatabaseDrop(details: Record<string, unknown>, error: unknown): void {
  if (isTransientDbError(error)) details[DB_DROP_DETAIL] = true;
}

export function droppedByDatabase(details: Readonly<Record<string, unknown>> | undefined): boolean {
  return details?.[DB_DROP_DETAIL] === true;
}
