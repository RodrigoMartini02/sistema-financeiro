// Log estruturado do coletor: uma linha JSON por evento, no console (os logs
// do Render Cron Job leem a saída padrão). Sem dependência nova.

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type LogContext = Record<string, unknown>;

export interface CollectorLogger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
}

type LogWriter = (line: string, level: LogLevel) => void;

const writeToConsole: LogWriter = (line, level) => {
  if (level === 'error' || level === 'warn') {
    console.error(line);
    return;
  }
  console.log(line);
};

/** Erros viram { name, message }: o JSON.stringify de um Error sai vazio. */
function serializeContext(context: LogContext): LogContext {
  return Object.fromEntries(
    Object.entries(context).map(([key, value]) => [
      key,
      value instanceof Error ? { name: value.name, message: value.message } : value,
    ]),
  );
}

export function createCollectorLogger(minimumLevel: LogLevel, write: LogWriter = writeToConsole): CollectorLogger {
  const minimumRank = LOG_LEVELS.indexOf(minimumLevel);

  const log = (level: LogLevel, message: string, context: LogContext = {}) => {
    if (LOG_LEVELS.indexOf(level) < minimumRank) {
      return;
    }
    write(JSON.stringify({ level, time: new Date().toISOString(), msg: message, ...serializeContext(context) }), level);
  };

  return {
    debug: (message, context) => log('debug', message, context),
    info: (message, context) => log('info', message, context),
    warn: (message, context) => log('warn', message, context),
    error: (message, context) => log('error', message, context),
  };
}

const MAX_QUERY_IN_MESSAGE = 500;

/** Erro sem mensagem (tempo esgotado do SDK do R2, por exemplo): nome e código, para o registro não ficar vazio. */
function unnamedError(error: Error): string {
  const code = (error as { code?: unknown }).code;
  return `${error.name || 'Error'}${typeof code === 'string' && code ? ` [${code}]` : ''}`;
}

/**
 * Mensagem do erro com a causa, quando houver. O Drizzle embrulha o erro do Postgres em
 * "Failed query: <SQL> params: ..." e guarda o motivo real em `cause`: o SQL fica curto e a causa aparece.
 */
export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const own = error.message || unnamedError(error);
  // `in` em vez de `error.cause`: o app importa este arquivo, e a configuração TypeScript do front não conhece `cause`.
  const cause: unknown = 'cause' in error ? error.cause : undefined;
  if (!(cause instanceof Error)) {
    return own;
  }
  const paramsAt = own.indexOf('\nparams:');
  const outer = paramsAt >= 0 ? own.slice(0, paramsAt) : own;
  const shortOuter = outer.length > MAX_QUERY_IN_MESSAGE ? `${outer.slice(0, MAX_QUERY_IN_MESSAGE)}…` : outer;
  const code = (cause as { code?: unknown }).code;
  return `${shortOuter} | causa: ${typeof code === 'string' && code ? `[${code}] ` : ''}${errorMessage(cause)}`;
}
