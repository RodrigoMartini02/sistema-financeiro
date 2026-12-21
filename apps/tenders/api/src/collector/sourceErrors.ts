// Fonte fora do ar: o portal não respondeu agora (HTTP 5xx, 429, 408, timeout ou rede caída).
// Não é falha da coleta: a fila adia a tarefa sem gastar tentativa e põe a fonte em espera.

/** Código de saída do coletor quando a fonte está indisponível (EX_UNAVAILABLE). */
export const SOURCE_UNAVAILABLE_EXIT_CODE = 69;

/** Respostas HTTP de indisponibilidade passageira: tentar de novo mais tarde. */
const UNAVAILABLE_STATUS: ReadonlySet<number> = new Set([408, 429, 500, 502, 503, 504]);

export class SourceUnavailableError extends Error {
  override name = 'SourceUnavailableError';
}

/** Erro da resposta HTTP sem sucesso: indisponibilidade nos códigos passageiros; falha comum nos demais (404, 400...). */
export function sourceStatusError(message: string, status: number): Error {
  return UNAVAILABLE_STATUS.has(status) ? new SourceUnavailableError(message) : new Error(message);
}

const MAX_CAUSE_DEPTH = 5;

/**
 * O erro (ou uma de suas causas) é indisponibilidade da fonte? Conta o erro próprio, o timeout da requisição
 * (AbortSignal.timeout) e a falha de rede do fetch ("fetch failed"). Erros do banco não contam: a queda
 * do Postgres tem tratamento próprio e não deve pôr a fonte em espera.
 */
export function isSourceUnavailable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === 'object'; depth += 1) {
    if (current instanceof SourceUnavailableError) return true;
    const { name, message } = current as { name?: unknown; message?: unknown };
    if (name === 'TimeoutError') return true;
    if (name === 'TypeError' && message === 'fetch failed') return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Marca nos detalhes da execução que ela parou porque a fonte estava fora do ar. */
export const SOURCE_OUTAGE_DETAIL = 'sourceOutage';

export function markSourceOutage(details: Record<string, unknown>, error: unknown): void {
  if (isSourceUnavailable(error)) details[SOURCE_OUTAGE_DETAIL] = true;
}

/** A execução parou por fonte fora do ar? (o histórico municipal sai então com SOURCE_UNAVAILABLE_EXIT_CODE). */
export function stoppedBySourceOutage(details: Readonly<Record<string, unknown>> | undefined): boolean {
  return details?.[SOURCE_OUTAGE_DETAIL] === true;
}
