import { collectionStopReason } from './blockTime';
import { HISTORY_OPERATION, MUNICIPAL_DATASETS, readMunicipalProgress, REFRESH_OPERATION } from './municipalProgress';
import { runMunicipalHistory } from './municipalRuns';
import type { MunicipalRefreshWindow } from './municipalSchedule';
import { municipalWindowKey } from './municipalSources';
import type { CollectorContext } from './runs';
import type { SourceVersion } from './tceRsSource';

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 60;

export interface RefreshProgress {
  attemptedAt?: string | null;
  confirmedAt?: string | null;
  failed?: boolean;
  version?: SourceVersion;
  records?: number;
}

export function dueMunicipalRefresh(
  queue: readonly MunicipalRefreshWindow[], progress: ReadonlyMap<string, RefreshProgress>, now: Date,
) {
  return queue.flatMap((item) => MUNICIPAL_DATASETS.map((dataset) => {
    const key = `${municipalWindowKey(item.window)}/${dataset}`;
    const state = progress.get(key);
    const attempted = state?.attemptedAt ? Date.parse(state.attemptedAt) : 0;
    const confirmed = state?.confirmedAt ? Date.parse(state.confirmedAt) : 0;
    const retry = state?.failed ? attempted + Math.min(item.cadenceMinutes, RETRY_MINUTES) * MINUTE_MS : 0;
    const next = Math.max(confirmed ? confirmed + item.cadenceMinutes * MINUTE_MS : 0, retry);
    return { ...item, dataset, key, next, attempted, state };
  })).filter(({ next }) => next <= now.getTime())
    .sort((left, right) => left.next - right.next || left.attempted - right.attempted);
}

function sourceVersion(value: unknown): SourceVersion | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const version = value as Record<string, unknown>;
  const etag = typeof version['etag'] === 'string' ? version['etag'] : undefined;
  const lastModified = typeof version['lastModified'] === 'string' ? version['lastModified'] : undefined;
  return etag || lastModified ? { etag, lastModified } : undefined;
}

export async function runDueMunicipalRefresh(context: CollectorContext, deadlineAt: number) {
  const queue = context.config.municipalRefresh ?? [];
  if (queue.length === 0) return { attempted: 0, failed: 0 };
  const { attempts, confirmed } = await readMunicipalProgress(context.db, {
    windows: queue.map(({ window }) => municipalWindowKey(window)),
  });
  const progress = new Map<string, RefreshProgress>();
  for (const row of confirmed) {
    const key = `${row.window}/${row.dataset}`;
    if (row.operation === HISTORY_OPERATION && progress.has(key)) continue;
    const records = row.details['sourceRecords'];
    // A versão histórica evita o download no primeiro ciclo. A cadência tem marco próprio.
    progress.set(key, {
      confirmedAt: row.operation === REFRESH_OPERATION ? row.finishedAt : undefined,
      version: sourceVersion(row.details['sourceVersion']),
      records: typeof records === 'number' ? records : undefined,
    });
  }
  for (const row of attempts) {
    if (row.operation !== REFRESH_OPERATION) continue;
    const key = `${row.window}/${row.dataset}`;
    progress.set(key, { ...progress.get(key), attemptedAt: row.finishedAt ?? row.startedAt,
      failed: row.status === 'FALHA' || row.details['completed'] !== true });
  }

  let attempted = 0;
  let failed = 0;
  for (const item of dueMunicipalRefresh(queue, progress, context.now())) {
    if (await collectionStopReason(context, deadlineAt)) break;
    const outcome = await runMunicipalHistory(context, item.window, item.dataset, deadlineAt, {
      cadenceMinutes: item.cadenceMinutes, version: item.state?.version, records: item.state?.records,
    });
    if (outcome.skipped) continue;
    attempted += 1;
    if (outcome.status === 'FALHA' || outcome.details['completed'] !== true) failed += 1;
    context.logger.info('Atualização de fonte municipal', {
      key: item.key, runId: outcome.runId, status: outcome.status, completed: outcome.details['completed'],
      unchanged: outcome.details['unchangedVersion'], read: outcome.recordsRead,
      inserted: outcome.newCount, updated: outcome.updatedCount, requests: outcome.requestCount,
      sourceContentLengthBytes: outcome.details['sourceContentLengthBytes'], archive: outcome.details['archive'],
    });
  }
  return { attempted, failed };
}
