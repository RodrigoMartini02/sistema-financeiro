import type { Request, RequestHandler } from 'express';

export type MeasureRead = <T>(name: string, read: () => Promise<T>) => Promise<T>;

export const untimedRead: MeasureRead = (_name, read) => read();

export function createServerTiming() {
  const startedAt = performance.now();
  const timings: string[] = [];
  const metric = (name: string, start: number) => `${name};dur=${Math.round(performance.now() - start)}`;
  const measure: MeasureRead = async (name, read) => {
    const start = performance.now();
    try {
      return await read();
    } finally {
      timings.push(metric(name, start));
    }
  };

  return {
    measure,
    header: (name: string) => [metric(name, startedAt), ...timings].join(', '),
  };
}


const timedRequests = new WeakMap<Request, ReturnType<typeof createServerTiming>>();
const timedPaths = new Set([
  '/api/tenders/auth/login', '/api/tenders/auth/google',
  '/api/tenders/access', '/api/tenders/dashboard', '/api/tenders/notices', '/api/tenders/contracts',
  '/api/tenders/notices/search', '/api/tenders/contracts/search',
]);

export const startTenderTiming: RequestHandler = (req, _res, next) => {
  if (timedPaths.has(req.path.replace(/\/$/, ''))) timedRequests.set(req, createServerTiming());
  next();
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
