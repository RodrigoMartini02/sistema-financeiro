import { addCalendarDays, isValidCalendarDate } from './dates';

export interface QueryWindow {
  from: string;
  to: string;
}

export interface RecordedQueryWindow extends QueryWindow {
  key: string;
  completed: boolean;
}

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
    return [{ key: query.key, from: query.from, to: query.to, completed: 'completed' in query && query.completed === true }];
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

export function splitQueryWindow({ from, to }: QueryWindow): [QueryWindow, QueryWindow] | null {
  if (from >= to) return null;
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const middle = addCalendarDays(from, Math.floor(span / 2));
  return [{ from, to: middle }, { from: addCalendarDays(middle, 1), to }];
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
