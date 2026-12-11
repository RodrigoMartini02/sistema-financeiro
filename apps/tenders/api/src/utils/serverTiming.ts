import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, RequestHandler } from 'express';

export type MeasureRead = <T>(name: string, read: () => Promise<T>) => Promise<T>;

export const untimedRead: MeasureRead = (_name, read) => read();

interface DatabaseTiming {
  operation: string;
  record: (phase: 'pool' | 'db', duration: number) => void;
}

const databaseTiming = new AsyncLocalStorage<DatabaseTiming>();

export function currentTenderDatabaseTiming(): DatabaseTiming | undefined {
  return databaseTiming.getStore();
}

export function createServerTiming() {
  const startedAt = performance.now();
  const timings: string[] = [];
  const metric = (name: string, start: number) => `${name};dur=${Math.round(performance.now() - start)}`;
  const database = (operation: string): DatabaseTiming => ({
    operation,
    record: (phase, duration) => timings.push(`${operation}-${phase};dur=${Math.round(duration)}`),
  });
  const measure: MeasureRead = async (name, read) => {
    const start = performance.now();
    try {
      return await databaseTiming.run(database(name), read);
    } finally {
      timings.push(metric(name, start));
    }
  };

  return {
    measure,
    run: (operation: string, next: () => void) => databaseTiming.run(database(operation), next),
    header: (name: string) => [metric(name, startedAt), ...timings].join(', '),
  };
}


const timedRequests = new WeakMap<Request, ReturnType<typeof createServerTiming>>();
const timedPaths = new Set([
  '/api/tenders/auth/login', '/api/tenders/auth/google',
  '/api/tenders/access', '/api/tenders/dashboard', '/api/tenders/notices', '/api/tenders/contracts',
  '/api/tenders/notices/search', '/api/tenders/contracts/search', '/api/tenders/notices/tracking-board',
]);

export const startTenderTiming: RequestHandler = (req, _res, next) => {
  const path = req.path.replace(/\/$/, '');
  if (!timedPaths.has(path)) return next();
  const timing = createServerTiming();
  timedRequests.set(req, timing);
  timing.run(path.slice('/api/tenders/'.length).replaceAll('/', '-'), next);
};

export function tenderTiming(req: Request) {
  return timedRequests.get(req) ?? createServerTiming();
}

export function measureTenderRequest(req: Request): MeasureRead {
  return timedRequests.get(req)?.measure ?? untimedRead;
}

export function tenderErrorTiming(req: Request): string | undefined {
  return timedRequests.get(req)?.header('request');
}
