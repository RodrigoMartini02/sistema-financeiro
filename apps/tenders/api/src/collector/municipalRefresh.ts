import { collectionStopReason } from './blockTime';
import { HISTORY_OPERATION, MUNICIPAL_DATASETS, readMunicipalProgress, REFRESH_OPERATION } from './municipalProgress';
import { runMunicipalHistory } from './municipalRuns';
import { interleaveMunicipalSources, type MunicipalRefreshWindow } from './municipalSchedule';
import { municipalWindowKey } from './municipalSources';
import type { CollectorContext } from './runs';
import type { SourceVersion } from './municipalSourceIo';

const MINUTE_MS = 60_000;
const RETRY_MINUTES = 60;
const MAX_RETRY_MINUTES = 1_440;

export interface RefreshProgress {
  attemptedAt?: string | null;
  confirmedAt?: string | null;
  failed?: boolean;
  failedAttempts?: number;
  version?: SourceVersion;
  records?: number;
}

export function dueMunicipalRefresh(
  queue: readonly MunicipalRefreshWindow[], progress: ReadonlyMap<string, RefreshProgress>, now: Date,
) {
  const due = queue.flatMap((item) => MUNICIPAL_DATASETS.map((dataset) => {
    const key = `${municipalWindowKey(item.window)}/${dataset}`;
    const state = progress.get(key);
    const attempted = state?.attemptedAt ? Date.parse(state.attemptedAt) : 0;
    const confirmed = state?.confirmedAt ? Date.parse(state.confirmedAt) : 0;
    const failedAttempts = Math.min(6, Math.max(1, state?.failedAttempts ?? 1));
    const delay = Math.min(item.cadenceMinutes, MAX_RETRY_MINUTES, RETRY_MINUTES * 2 ** (failedAttempts - 1));
    const retry = state?.failed ? attempted + delay * MINUTE_MS : 0;
    const next = Math.max(confirmed ? confirmed + item.cadenceMinutes * MINUTE_MS : 0, retry);
    return { ...item, dataset, key, next, attempted, state };
  })).filter(({ next }) => next <= now.getTime())
    .sort((left, right) => left.next - right.next || left.attempted - right.attempted);
  return interleaveMunicipalSources(due);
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
  const latestConfirmation = new Map<string, (typeof confirmed)[number]>();
  for (const row of confirmed) {
    const key = `${row.window}/${row.dataset}`;
    if (row.id > (latestConfirmation.get(key)?.id ?? 0)) latestConfirmation.set(key, row);
  }
  const progress = new Map<string, RefreshProgress>();
  for (const [key, row] of latestConfirmation) {
    const records = row.details['sourceRecords'];
    const version = sourceVersion(row.details['sourceVersion']);
    // A fonte versionada pode responder 304 no primeiro ciclo. As demais já foram lidas na carga local.
    progress.set(key, {
      confirmedAt: row.operation === HISTORY_OPERATION && version ? undefined : row.finishedAt,
      version,
      records: typeof records === 'number' ? records : undefined,
    });
  }
  for (const row of attempts) {
    if (row.operation !== REFRESH_OPERATION) continue;
    const key = `${row.window}/${row.dataset}`;
    if (row.id < (latestConfirmation.get(key)?.id ?? 0)) continue;
    const attemptsSinceSuccess = row.details['failedAttempts'];
    progress.set(key, { ...progress.get(key), attemptedAt: row.finishedAt ?? row.startedAt,
      failed: row.status === 'FALHA' || row.details['completed'] !== true,
      failedAttempts: typeof attemptsSinceSuccess === 'number' ? attemptsSinceSuccess : undefined });
  }

  let attempted = 0;
  let failed = 0;
  for (const item of dueMunicipalRefresh(queue, progress, context.now())) {
    if (await collectionStopReason(context, deadlineAt)) break;
    const outcome = await runMunicipalHistory(context, item.window, item.dataset, deadlineAt, {
      cadenceMinutes: item.cadenceMinutes, version: item.state?.version, records: item.state?.records,
      failedAttempts: item.state?.failed ? item.state.failedAttempts ?? 1 : 0,
    });
    if (outcome.skipped) continue;
    attempted += 1;
    if (outcome.status === 'FALHA' || outcome.details['completed'] !== true) failed += 1;
    context.logger.info('Atualização de fonte municipal', {
      key: item.key, runId: outcome.runId, status: outcome.status, completed: outcome.details['completed'],
      unchanged: outcome.details['unchangedVersion'], read: outcome.recordsRead,
      inserted: outcome.newCount, updated: outcome.updatedCount, requests: outcome.requestCount,
      pncpDuplicates: outcome.details['pncpDuplicates'],
      sourceContentLengthBytes: outcome.details['sourceContentLengthBytes'], archive: outcome.details['archive'],
    });
  }
  return { attempted, failed };
}
