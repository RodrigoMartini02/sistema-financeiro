// O que o executor da fila e o comando `municipal-batch` combinam (plano .plans/trava-de-contratos-e-lote-dos-tces.md).
// Fica num módulo sem dependências: o executor o lê sem carregar o coletor.

/** Teto de municípios por lote. */
export const MUNICIPAL_BATCH_MAX_WINDOWS = 25;

/** Espera da fila pela trava do banco antes de adiar, em minutos. */
export const QUEUE_LOCK_WAIT_MINUTES = 10;

/** Mensagem da linha JSON de cada município na saída de `municipal-batch`. */
export const MUNICIPAL_BATCH_LINE = 'municipio do lote';

export const MunicipalBatchResult = {
  Completed: 'completed',
  Failed: 'failed',
  Deferred: 'deferred',
  SourceUnavailable: 'source-unavailable',
} as const;
export type MunicipalBatchResult = (typeof MunicipalBatchResult)[keyof typeof MunicipalBatchResult];

export interface MunicipalBatchOutcome {
  window: string;
  result: MunicipalBatchResult;
  reason?: string;
  runIds: number[];
}

const RESULTS: ReadonlySet<string> = new Set(Object.values(MunicipalBatchResult));

/** Lê uma linha da saída do lote; nula quando não é a linha de um município. */
export function parseMunicipalBatchLine(line: string): MunicipalBatchOutcome | null {
  if (!line.includes(MUNICIPAL_BATCH_LINE)) return null;
  try {
    const value: unknown = JSON.parse(line);
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    if (record['msg'] !== MUNICIPAL_BATCH_LINE || typeof record['window'] !== 'string' || typeof record['result'] !== 'string'
      || !RESULTS.has(record['result'])) return null;
    const runIds = Array.isArray(record['runIds']) ? record['runIds'].filter((id): id is number => Number.isSafeInteger(id)) : [];
    return {
      window: record['window'],
      result: record['result'] as MunicipalBatchResult,
      ...(typeof record['reason'] === 'string' ? { reason: record['reason'] } : {}),
      runIds,
    };
  } catch {
    return null;
  }
}
