import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { tenderCollectionRuns } from '../db/schema';
import type { TendersDb } from './database';
import type { MunicipalDataset } from './municipalSources';

export const HISTORY_OPERATION = 'municipal-history';
export const REFRESH_OPERATION = 'municipal-refresh';
export const MUNICIPAL_DATASETS = ['notices', 'contracts'] as const satisfies readonly MunicipalDataset[];
const OPERATIONS = [HISTORY_OPERATION, REFRESH_OPERATION] as const;

interface ProgressQuery {
  windows?: string[];
  municipality?: string;
  dataset?: MunicipalDataset;
  year?: number;
  operation?: (typeof OPERATIONS)[number];
}

export async function readMunicipalProgress(db: TendersDb, filter: ProgressQuery) {
  const details = tenderCollectionRuns.details;
  const window = sql<string>`${details}->>'window'`;
  const dataset = sql<string>`${details}->>'dataset'`;
  const operation = sql<string>`${details}->>'operation'`;
  const scope = and(
    eq(tenderCollectionRuns.type, 'MANUAL'),
    inArray(operation, filter.operation ? [filter.operation] : [...OPERATIONS]),
    filter.windows ? sql`${window} = ANY(${sql.param(filter.windows)}::text[])` : undefined,
    filter.municipality ? eq(sql`${details}->>'municipality'`, filter.municipality) : undefined,
    filter.dataset ? eq(dataset, filter.dataset) : undefined,
    filter.year ? eq(sql`${details}->>'year'`, String(filter.year)) : undefined,
  );

  const select = () => db.selectDistinctOn([window, dataset, operation], {
    id: tenderCollectionRuns.id,
    status: tenderCollectionRuns.status,
    startedAt: tenderCollectionRuns.startedAt,
    finishedAt: tenderCollectionRuns.finishedAt,
    recordsRead: tenderCollectionRuns.recordsRead,
    details,
    window,
    dataset,
    operation,
  }).from(tenderCollectionRuns);
  const order = [window, dataset, operation, desc(tenderCollectionRuns.id)] as const;
  const [attempts, confirmed] = await Promise.all([
    select().where(scope).orderBy(...order),
    select().where(and(scope, inArray(tenderCollectionRuns.status, ['SUCESSO', 'PARCIAL']),
      eq(sql`${details}->>'completed'`, 'true'))).orderBy(...order),
  ]);
  return { attempts, confirmed };
}
