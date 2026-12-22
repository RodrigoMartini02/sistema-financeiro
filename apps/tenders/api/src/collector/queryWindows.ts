import { addCalendarDays, isValidCalendarDate } from './dates';

export interface QueryWindow {
  from: string;
  to: string;
}

export interface RecordedQueryWindow extends QueryWindow {
  key: string;
  completed: boolean;
  attempted?: boolean;
  stoppedBy?: string;
  /**
   * Dia corrente da coleta diária que o PNCP não deixou ler de forma consistente: as páginas lidas foram gravadas, a
   * janela não conta como cobertura e é relida na rodada seguinte (o dia corrente e o anterior sempre são).
   */
  provisional?: boolean;
}

/** Novas leituras de uma janela de um dia cuja paginação mudou durante a leitura, antes de ela ficar pendente. */
export const PAGINATION_RETRIES = 2;

export function recordedQueryWindows(details: unknown): RecordedQueryWindow[] {
  if (typeof details !== 'object' || details === null || !('queries' in details) || !Array.isArray(details.queries)) {
    return [];
  }
  return details.queries.flatMap((query: unknown) => {
    if (typeof query !== 'object' || query === null || !('key' in query) || typeof query.key !== 'string' ||
      !('from' in query) || typeof query.from !== 'string' || !isValidCalendarDate(query.from) ||
      !('to' in query) || typeof query.to !== 'string' || !isValidCalendarDate(query.to) || query.from > query.to) {
      return [];
    }
    return [{
      key: query.key,
      from: query.from,
      to: query.to,
      completed: 'completed' in query && query.completed === true,
      ...('attempted' in query && typeof query.attempted === 'boolean' ? { attempted: query.attempted } : {}),
      ...('stoppedBy' in query && typeof query.stoppedBy === 'string' ? { stoppedBy: query.stoppedBy } : {}),
      ...('provisional' in query && query.provisional === true ? { provisional: true } : {}),
    }];
  });
}

/** Subtract confirmed ranges without joining gaps across already covered days. */
export function pendingQueryWindows({ from, to }: QueryWindow, confirmed: readonly QueryWindow[]): QueryWindow[] {
  const pending: QueryWindow[] = [];
  let next = from;
  for (const window of [...confirmed].sort((a, b) => a.from.localeCompare(b.from))) {
    if (window.from > to || next > to) break;
    if (window.to < next) continue;
    if (window.from > next) pending.push({ from: next, to: addCalendarDays(window.from, -1) });
    next = addCalendarDays(window.to, 1);
  }
  if (next <= to) pending.push({ from: next, to });
  return pending;
}

/** Confirmada ou provisória: não impede a conclusão da coleta diária. */
export function queryWindowSettled(window: Pick<RecordedQueryWindow, 'completed' | 'provisional'>): boolean {
  return window.completed || window.provisional === true;
}

/** Só o dia corrente da coleta diária pode ficar provisório; os outros dias confirmam a cobertura. */
export function isOpenDayWindow(window: QueryWindow, today: string, operation: 'daily' | 'history'): boolean {
  return operation === 'daily' && window.from === today && window.to === today;
}

/**
 * Lê a janela e, enquanto a falha for de paginação, lê de novo até `retries` vezes. `read` recebe o número da nova
 * tentativa (0 na primeira leitura).
 */
export async function readRetryingPagination<T extends string>(
  read: (retry: number) => Promise<T | null>, retries = PAGINATION_RETRIES,
): Promise<{ issue: T | null; retries: number }> {
  let issue = await read(0);
  let retry = 0;
  while (issue === 'pagination' && retry < retries) {
    retry += 1;
    issue = await read(retry);
  }
  return { issue, retries: retry };
}

export function splitQueryWindow({ from, to }: QueryWindow): [QueryWindow, QueryWindow] | null {
  if (from >= to) return null;
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const middle = addCalendarDays(from, Math.floor(span / 2));
  return [{ from, to: middle }, { from: addCalendarDays(middle, 1), to }];
}

/** Uma janela que já consumiu seu tempo volta em dias verificáveis separadamente. */
export function splitSlowQueryWindows(windows: readonly QueryWindow[], previous: readonly RecordedQueryWindow[]): QueryWindow[] {
  const slow = previous.filter(({ completed, attempted, stoppedBy }) =>
    !completed && attempted !== false && (stoppedBy === 'time' || stoppedBy === 'timeout'));
  return windows.flatMap((window) => {
    if (!slow.some((attempt) => attempt.from <= window.to && window.from <= attempt.to)) return [window];
    const days: QueryWindow[] = [];
    for (let day = window.from; day <= window.to; day = addCalendarDays(day, 1)) days.push({ from: day, to: day });
    return days;
  });
}

/** Dá uma primeira oportunidade a cada consulta antes de fazer a segunda janela da mesma chave. */
export function interleaveQueryWindows<T>(groups: ReadonlyArray<readonly T[]>): T[] {
  return groups.flatMap((group) => group.map((window, index) => ({ window, index })))
    .sort((left, right) => left.index - right.index)
    .map(({ window }) => window);
}

export function remainingQueryTime(now: () => Date, deadlineAt?: number): (() => number) | undefined {
  return deadlineAt === undefined ? undefined : () => deadlineAt - now().getTime();
}

/** Ranges may overlap. Only confirmed ranges can bridge a missing day. */
export function firstMissingDay(from: string, windows: readonly QueryWindow[]): string {
  let next = from;
  for (const range of [...windows].sort((a, b) => a.from.localeCompare(b.from))) {
    if (range.from > next) {
      break;
    }
    if (range.to >= next) {
      next = addCalendarDays(range.to, 1);
    }
  }
  return next;
}

export function nextDailyQueryWindow(
  today: string,
  previous: readonly RecordedQueryWindow[],
  windowDays: number,
  confirmed: readonly QueryWindow[] = previous.filter((range) => range.completed),
): QueryWindow {
  const yesterday = addCalendarDays(today, -1);
  const from = previous.reduce((first, range) => range.from < first ? range.from : first, yesterday);
  const missing = firstMissingDay(from, confirmed);
  const start = missing < yesterday ? missing : yesterday;
  const cap = addCalendarDays(start, windowDays - 1);
  return { from: start, to: cap < today ? cap : today };
}
