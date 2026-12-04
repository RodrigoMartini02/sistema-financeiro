import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { tenderCollectionRuns, tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import { ARCHIVE_DATASETS, type ArchiveDataset } from './archive';
import type { TendersDb } from './database';
import { brasiliaDate } from './dates';
import {
  MunicipalSource,
  mapMunicipalContract,
  mapMunicipalNotice,
  municipalWindowKey,
  readMunicipalSource,
  type MunicipalDataset,
  type MunicipalNotice,
  type MunicipalWindow,
} from './municipalSources';
import { COLLECTOR_LOCK_KEYS } from './repository';
import { RunContractStore } from './runContractStore';
import { withCollectionRun, type CollectorContext, type RunOutcome } from './runs';

const MUNICIPAL_DATASETS: readonly MunicipalDataset[] = ['notices', 'contracts'];
const HISTORY_OPERATION = 'municipal-history';
const ARCHIVES = {
  [MunicipalSource.Petropolis]: {
    notices: ARCHIVE_DATASETS.petropolisNotices,
    contracts: ARCHIVE_DATASETS.petropolisContracts,
  },
  [MunicipalSource.TceRj]: {
    notices: ARCHIVE_DATASETS.tceRjNotices,
    contracts: ARCHIVE_DATASETS.tceRjContracts,
  },
} as const satisfies Record<MunicipalSource, Record<MunicipalDataset, ArchiveDataset>>;

async function upsertMunicipalNotices(db: TendersDb, source: MunicipalSource, notices: readonly MunicipalNotice[]) {
  if (notices.length === 0) return { inserted: 0, updated: 0 };

  return db.transaction(async (tx) => {
    const known = await tx.select({
      nativeId: tenderNoticeSourceRefs.nativeId,
      noticeId: tenderNotices.id,
      pncp: tenderNotices.pncpControlNumber,
      hash: tenderNotices.payloadHash,
    }).from(tenderNoticeSourceRefs)
      .innerJoin(tenderNotices, eq(tenderNoticeSourceRefs.noticeId, tenderNotices.id))
      .where(and(eq(tenderNoticeSourceRefs.source, source), inArray(tenderNoticeSourceRefs.nativeId, notices.map(({ nativeId }) => nativeId))));
    const existing = new Map(known.map((row) => [row.nativeId, row]));
    const officialLinks = source === MunicipalSource.Petropolis
      ? notices.flatMap(({ row }) => row.sourceSystemLink ? [row.sourceSystemLink] : [])
      : [];
    const canonical = officialLinks.length > 0 ? await tx.select({
      id: tenderNotices.id,
      link: tenderNotices.sourceSystemLink,
    }).from(tenderNotices).where(and(isNotNull(tenderNotices.pncpControlNumber), inArray(tenderNotices.sourceSystemLink, officialLinks))) : [];
    const idsByLink = new Map<string | null, number | null>();
    for (const row of canonical) idsByLink.set(row.link, idsByLink.has(row.link) ? null : row.id);
    let inserted = 0;
    let updated = 0;
    for (const notice of notices) {
      const previous = existing.get(notice.nativeId);
      if (previous) {
        if (previous.pncp === null && previous.hash !== notice.row.payloadHash) {
          await tx.update(tenderNotices).set({ ...notice.row, lastCollectedAt: sql`now()` }).where(eq(tenderNotices.id, previous.noticeId));
          updated += 1;
        }
        await tx.update(tenderNoticeSourceRefs).set({ sourceDate: notice.sourceDate })
          .where(and(eq(tenderNoticeSourceRefs.source, source), eq(tenderNoticeSourceRefs.nativeId, notice.nativeId)));
        continue;
      }
      let noticeId = idsByLink.get(notice.row.sourceSystemLink ?? null);
      if (!noticeId) {
        const [stored] = await tx.insert(tenderNotices).values(notice.row).returning({ id: tenderNotices.id });
        if (!stored) throw new Error('Edital municipal sem ID após inserção.');
        noticeId = stored.id;
        inserted += 1;
      }
      await tx.insert(tenderNoticeSourceRefs).values({ source, nativeId: notice.nativeId, noticeId, sourceDate: notice.sourceDate });
    }
    return { inserted, updated };
  });
}

function scrubSupplierDocument(raw: Record<string, unknown>): Record<string, unknown> {
  const document = raw['CNPJCPFContratado'];
  if (typeof document === 'string' && document.replace(/\D/g, '').length === 14) return raw;
  const { CNPJCPFContratado: _hidden, ...publicData } = raw;
  return publicData;
}

export function runMunicipalHistory(
  context: CollectorContext,
  window: MunicipalWindow,
  dataset: MunicipalDataset,
  deadlineAt = Number.POSITIVE_INFINITY,
): Promise<RunOutcome> {
  const lock = dataset === 'contracts' ? COLLECTOR_LOCK_KEYS.contracts : COLLECTOR_LOCK_KEYS.collection;
  let requests = 0;
  const countedFetch: typeof fetch = (input, init) => {
    requests += 1;
    return fetch(input, init);
  };
  return withCollectionRun(context, 'MANUAL', lock, async (tally, archive, runId) => {
    Object.assign(tally.details, {
      operation: HISTORY_OPERATION,
      source: window.source,
      window: municipalWindowKey(window),
      municipality: window.municipality.code,
      year: window.year,
      dataset,
      completed: false,
      coverage: 'municipal',
    });
    const seen = new Set<string>();
    const baseArchive = ARCHIVES[window.source][dataset];
    let store: RunContractStore | undefined;
    try {
      if (!context.storage) throw new Error('Configure o R2 para persistir o acervo bruto da fonte municipal.');
      for await (const page of readMunicipalSource(window, dataset, countedFetch)) {
        if (context.now().getTime() >= deadlineAt) {
          tally.addError({ kind: 'deadline', dataset });
          return;
        }
        tally.recordsRead += page.length;
        const accept = <T>(entry: T | null, keyOf: (entry: T) => string): entry is T => {
          if (!entry) {
            tally.addDetailCount('rejected', 1);
            return false;
          }
          const key = keyOf(entry);
          if (seen.has(key)) {
            tally.addDetailCount('duplicates', 1);
            return false;
          }
          seen.add(key);
          return true;
        };
        await archive.append(baseArchive, dataset === 'contracts' ? page.map(scrubSupplierDocument) : page, {
          scope: municipalWindowKey(window),
        });
        if (dataset === 'notices') {
          const notices = page.map((raw) => mapMunicipalNotice(window, raw)).filter((entry) => accept(entry, (notice) => notice.nativeId));
          const result = await upsertMunicipalNotices(context.db, window.source, notices);
          tally.addDetailCount('accepted', notices.length);
          tally.newCount += result.inserted;
          tally.updatedCount += result.updated;
        } else {
          const contracts = page.map((raw) => mapMunicipalContract(window, raw)).filter((entry) => accept(entry, (contract) => contract.pncpControlNumber));
          tally.addDetailCount('accepted', contracts.length);
          if (contracts.length > 0) {
            store ??= await RunContractStore.open(context, tally, runId, brasiliaDate(context.now()));
            const result = await store.writer.upsert(contracts);
            tally.newCount += result.insertedCount;
            tally.updatedCount += result.updatedCount;
          }
        }
      }
      const complete = async () => { tally.details['completed'] = true; };
      if (store) {
        await store.publish(archive, complete);
      } else {
        await archive.flush();
        if ((archive.summary()?.failures ?? 0) === 0) await complete();
      }
    } finally {
      await store?.close();
    }
  }, () => requests);
}

export async function runQueuedMunicipalHistory(context: CollectorContext, deadlineAt: number): Promise<RunOutcome> {
  const queue = context.config.municipalHistory ?? [];
  if (queue.length === 0 || context.now().getTime() >= deadlineAt) {
    return { skipped: true, reason: 'Sem janelas de fontes municipais configuradas ou sem tempo na rotina' };
  }
  const runs = await context.db.select({ id: tenderCollectionRuns.id, details: tenderCollectionRuns.details })
    .from(tenderCollectionRuns)
    .where(sql`${tenderCollectionRuns.details}->>'operation' = ${HISTORY_OPERATION}`);
  const confirmed = new Set<string>();
  const lastAttempt = new Map<string, number>();
  for (const { id, details } of runs) {
    const key = `${details['window']}/${details['dataset']}`;
    lastAttempt.set(key, Math.max(id, lastAttempt.get(key) ?? 0));
    if (details['completed'] === true) confirmed.add(key);
  }
  const pending = queue.flatMap((window) => MUNICIPAL_DATASETS.map((dataset) => ({
    window, dataset, key: `${municipalWindowKey(window)}/${dataset}`,
  }))).filter(({ key }) => !confirmed.has(key))
    .sort((a, b) => (lastAttempt.get(a.key) ?? 0) - (lastAttempt.get(b.key) ?? 0))[0];
  return pending ? runMunicipalHistory(context, pending.window, pending.dataset, deadlineAt) :
    { skipped: true, reason: 'Sem janelas de fontes municipais pendentes' };
}
