import { addCalendarDays } from './dates';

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
      !('from' in query) || typeof query.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(query.from) ||
      !('to' in query) || typeof query.to !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(query.to) || query.from > query.to) {
      return [];
    }
    return [{ key: query.key, from: query.from, to: query.to, completed: 'completed' in query && query.completed === true }];
  });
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

export function nextDailyQueryWindow(today: string, previous: readonly RecordedQueryWindow[], windowDays: number): QueryWindow {
  const yesterday = addCalendarDays(today, -1);
  const from = previous.reduce((first, range) => range.from < first ? range.from : first, yesterday);
  const missing = firstMissingDay(from, previous.filter((range) => range.completed));
  const start = missing < yesterday ? missing : yesterday;
  const cap = addCalendarDays(start, windowDays - 1);
  return { from: start, to: cap < today ? cap : today };
}
