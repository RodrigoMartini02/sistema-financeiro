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
