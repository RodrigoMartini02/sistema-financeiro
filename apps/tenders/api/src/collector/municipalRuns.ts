import { and, eq, getTableColumns, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { tenderNotices, tenderNoticeSourceRefs, type NewTenderNotice } from '../db/schema';
import { ARCHIVE_DATASETS, type ArchiveDataset, type RunArchive } from './archive';
import type { TendersDb } from './database';
import { collectionStopReason, flushArchiveOrAbort } from './blockTime';
import { brasiliaDate } from './dates';
import {
  MunicipalSource,
  mapMunicipalContract,
  mapMunicipalNotice,
  municipalPncpContractNumber,
  municipalWindowKey,
  readMunicipalSource,
  type MunicipalDataset,
  type MunicipalNotice,
  type MunicipalWindow,
  type SourceRow,
} from './municipalSources';
import { HISTORY_OPERATION, MUNICIPAL_DATASETS, readMunicipalProgress, REFRESH_OPERATION } from './municipalProgress';
import { COLLECTOR_LOCK_KEYS } from './repository';
import { tcePePdfLink } from './tcePeSource';
import { tceMaPdfLink } from './tceMaSource';
import { tceRsDetailLink } from './tceRsSource';
import type { SourceVersion } from './municipalSourceIo';
import { RunContractStore } from './runContractStore';
import { refreshDueMunicipalRecords } from './municipalRecordRuns';
import { withCollectionRun, type CollectorContext, type RunOutcome, type RunTally } from './runs';

export interface MunicipalRefreshCheckpoint {
  cadenceMinutes: number;
  version?: SourceVersion;
  records?: number;
  failedAttempts?: number;
}
const NOTICE_WRITE_BATCH_SIZE = 250;
const NOTICE_COLUMNS = getTableColumns(tenderNotices);
type NoticeReference = typeof tenderNoticeSourceRefs.$inferInsert;

function* noticeBatches<T>(rows: readonly T[]): Iterable<T[]> {
  for (let from = 0; from < rows.length; from += NOTICE_WRITE_BATCH_SIZE) {
    yield rows.slice(from, from + NOTICE_WRITE_BATCH_SIZE);
  }
}

async function insertMunicipalNotices(db: TendersDb, notices: readonly MunicipalNotice[]): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const batch of noticeBatches(notices)) {
    // Reserve the IDs before writing, so references never depend on RETURNING order or payload uniqueness.
    const { rows: reserved } = await db.execute<{ id: string }>(sql`
      select nextval(pg_get_serial_sequence('licitacoes.edital', 'id')) as id
      from generate_series(1, ${batch.length}::int)`);
    const rows = batch.map(({ nativeId, row }, index) => {
      const id = Number(reserved[index]?.id);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Não foi possível reservar o ID do edital municipal.');
      ids.set(nativeId, id);
      return { ...row, id };
    });
    await db.insert(tenderNotices).values(rows);
  }
  return ids;
}

async function updateMunicipalNotices(db: TendersDb, rows: readonly (NewTenderNotice & { id: number })[]): Promise<number> {
  const groups = new Map<string, { fields: (keyof NewTenderNotice)[]; rows: (NewTenderNotice & { id: number })[] }>();
  for (const row of rows) {
    const fields = (Object.keys(row) as (keyof NewTenderNotice)[])
      .filter((field) => field !== 'id' && field !== 'lastCollectedAt' && row[field] !== undefined).sort();
    const key = fields.join('/');
    const group = groups.get(key) ?? { fields, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }

  let updated = 0;
  for (const group of groups.values()) {
    const assignments = Object.fromEntries(group.fields.map((field) => [field, sql`excluded.${sql.identifier(NOTICE_COLUMNS[field].name)}`]));
    for (const batch of noticeBatches(group.rows)) {
      const result = await db.insert(tenderNotices).values(batch).onConflictDoUpdate({
        target: tenderNotices.id,
        set: { ...assignments, lastCollectedAt: sql`now()` },
        setWhere: isNull(tenderNotices.pncpControlNumber),
      });
      updated += result.rowCount ?? 0;
    }
  }
  return updated;
}

const ARCHIVES = {
  [MunicipalSource.Petropolis]: {
    notices: ARCHIVE_DATASETS.petropolisNotices,
    contracts: ARCHIVE_DATASETS.petropolisContracts,
  },
  [MunicipalSource.TcePe]: {
    notices: ARCHIVE_DATASETS.tcePeNotices,
    contracts: ARCHIVE_DATASETS.tcePeContracts,
  },
  [MunicipalSource.TcePr]: {
    notices: ARCHIVE_DATASETS.tcePrNotices,
    contracts: ARCHIVE_DATASETS.tcePrContracts,
  },
  [MunicipalSource.TceCe]: {
    notices: ARCHIVE_DATASETS.tceCeNotices,
    contracts: ARCHIVE_DATASETS.tceCeContracts,
  },
  [MunicipalSource.TceMa]: {
    notices: ARCHIVE_DATASETS.tceMaNotices,
    contracts: ARCHIVE_DATASETS.tceMaContracts,
  },
  [MunicipalSource.TceMaSacop]: {
    notices: ARCHIVE_DATASETS.tceMaSacopNotices,
    contracts: ARCHIVE_DATASETS.tceMaSacopContracts,
  },
  [MunicipalSource.TceRs]: {
    notices: ARCHIVE_DATASETS.tceRsNotices,
    contracts: ARCHIVE_DATASETS.tceRsContracts,
  },
  [MunicipalSource.TceRj]: {
    notices: ARCHIVE_DATASETS.tceRjNotices,
    contracts: ARCHIVE_DATASETS.tceRjContracts,
  },
  [MunicipalSource.TceRn]: {
    notices: ARCHIVE_DATASETS.tceRnNotices,
    contracts: ARCHIVE_DATASETS.tceRnContracts,
  },
} as const satisfies Record<MunicipalSource, Record<MunicipalDataset, ArchiveDataset>>;

export async function upsertMunicipalNotices(
  db: TendersDb, source: MunicipalSource | 'diario-oficial', notices: readonly MunicipalNotice[], archiveChanges?: (ids: string[]) => Promise<void>,
) {
  if (notices.length === 0) return { inserted: 0, updated: 0 };

  return db.transaction(async (tx) => {
    const known = await tx.select({
      nativeId: tenderNoticeSourceRefs.nativeId,
      noticeId: tenderNotices.id,
      pncp: tenderNotices.pncpControlNumber,
      hash: tenderNotices.payloadHash,
      link: tenderNotices.sourceSystemLink,
      sourceDate: tenderNoticeSourceRefs.sourceDate,
    }).from(tenderNoticeSourceRefs)
      .innerJoin(tenderNotices, eq(tenderNoticeSourceRefs.noticeId, tenderNotices.id))
      .where(and(eq(tenderNoticeSourceRefs.source, source), inArray(tenderNoticeSourceRefs.nativeId, notices.map(({ nativeId }) => nativeId))));
    const existing = new Map(known.map((row) => [row.nativeId, row]));
    const officialLinks = notices.flatMap(({ row }) => {
      const link = row.sourceSystemLink;
      return link && (source === MunicipalSource.Petropolis || tcePePdfLink(link) || tceRsDetailLink(link) || tceMaPdfLink(link)) ? [link] : [];
    });
    const officialPurchases = notices.flatMap(({ officialPurchaseId }) => officialPurchaseId ? [officialPurchaseId] : []);
    const canonicalScope = or(
      officialLinks.length ? inArray(tenderNotices.sourceSystemLink, officialLinks) : undefined,
      officialPurchases.length ? inArray(tenderNotices.pncpControlNumber, officialPurchases) : undefined,
    );
    const canonical = canonicalScope ? await tx.select({
      id: tenderNotices.id,
      link: tenderNotices.sourceSystemLink,
      control: tenderNotices.pncpControlNumber,
      municipality: tenderNotices.cityIbgeCode,
      sphere: tenderNotices.governmentSphere,
    }).from(tenderNotices).where(and(isNotNull(tenderNotices.pncpControlNumber), canonicalScope)) : [];
    const idsByLink = new Map<string | null, number | null>();
    const idsByPurchase = new Map<string, number>();
    for (const row of canonical) {
      idsByLink.set(row.link, idsByLink.has(row.link) ? null : row.id);
      if (row.control && row.municipality && row.sphere === 'M') idsByPurchase.set(`${row.municipality}/${row.control}`, row.id);
    }
    const changedIds = notices.filter((notice) => {
      const previous = existing.get(notice.nativeId);
      return !previous || previous.sourceDate !== notice.sourceDate || municipalNoticeNeedsUpdate(previous, notice.row);
    }).map(({ nativeId }) => nativeId);
    if (archiveChanges && changedIds.length > 0) await archiveChanges(changedIds);
    const newNotices: MunicipalNotice[] = [];
    const updates = new Map<number, NewTenderNotice & { id: number }>();
    const newReferences: NoticeReference[] = [];
    const dateChanges: NoticeReference[] = [];
    for (const notice of notices) {
      const previous = existing.get(notice.nativeId);
      if (previous) {
        if (municipalNoticeNeedsUpdate(previous, notice.row)) {
          updates.set(previous.noticeId, { ...updates.get(previous.noticeId), ...notice.row, id: previous.noticeId });
        }
        if (previous.sourceDate !== notice.sourceDate) {
          dateChanges.push({ source, nativeId: notice.nativeId, noticeId: previous.noticeId, sourceDate: notice.sourceDate });
        }
        continue;
      }
      const noticeId = (notice.officialPurchaseId && idsByPurchase.get(`${notice.row.cityIbgeCode}/${notice.officialPurchaseId}`)) ||
        idsByLink.get(notice.row.sourceSystemLink ?? null);
      if (noticeId) newReferences.push({ source, nativeId: notice.nativeId, noticeId, sourceDate: notice.sourceDate });
      else newNotices.push(notice);
    }

    const inserted = await insertMunicipalNotices(tx, newNotices);
    for (const { nativeId, sourceDate } of newNotices) {
      const noticeId = inserted.get(nativeId);
      if (noticeId === undefined) throw new Error('Edital municipal sem ID após inserção.');
      newReferences.push({ source, nativeId, noticeId, sourceDate });
    }
    for (const batch of noticeBatches(newReferences)) await tx.insert(tenderNoticeSourceRefs).values(batch);
    for (const batch of noticeBatches(dateChanges)) {
      await tx.insert(tenderNoticeSourceRefs).values(batch).onConflictDoUpdate({
        target: [tenderNoticeSourceRefs.source, tenderNoticeSourceRefs.nativeId],
        set: { sourceDate: sql`excluded.data_fonte` },
      });
    }
    return { inserted: inserted.size, updated: await updateMunicipalNotices(tx, [...updates.values()]) };
  });
}

export function municipalNoticeNeedsUpdate(
  previous: { pncp: string | null; hash: string; link: string | null },
  row: Pick<NewTenderNotice, 'payloadHash' | 'sourceSystemLink'>,
): boolean {
  return previous.pncp === null && (previous.hash !== row.payloadHash || previous.link !== (row.sourceSystemLink ?? null));
}

function scrubSupplierDocument(raw: Record<string, unknown>): Record<string, unknown> {
  const publicData = { ...raw };
  for (const key of ['CNPJCPFContratado', 'CPF_CNPJ', 'NumeroDocumento', 'NumeroDocumentoAjustado', 'NR_DOCUMENTO', 'NR_DOCUMENTO_FORNECEDOR', 'NR_DOCUMENTO_VENCEDOR']) {
    const document = raw[key];
    if (key in raw && (typeof document !== 'string' || document.replace(/\D/g, '').length !== 14)) delete publicData[key];
  }
  return publicData;
}

export function runMunicipalHistory(
  context: CollectorContext,
  window: MunicipalWindow,
  dataset: MunicipalDataset,
  deadlineAt = Number.POSITIVE_INFINITY,
  refresh?: MunicipalRefreshCheckpoint,
): Promise<RunOutcome> {
  const lock = dataset === 'contracts' ? COLLECTOR_LOCK_KEYS.contracts : COLLECTOR_LOCK_KEYS.collection;
  const work = municipalHistoryWork(context, window, dataset, deadlineAt, refresh);
  return withCollectionRun(context, 'MANUAL', lock, work.run, work.requestCount);
}

/**
 * Armazém de contratos dividido pelas janelas de um lote (municipalBatch.ts): aberto pelo lote na primeira janela que
 * tiver contratos, publicado uma vez no fim e fechado pelo lote.
 */
export interface SharedContractStore {
  get(): Promise<RunContractStore>;
}

export interface MunicipalHistoryWork {
  run: (tally: RunTally, archive: RunArchive, runId: number) => Promise<void>;
  requestCount: () => number;
  /**
   * Só com armazém compartilhado: a conclusão da janela, chamada pelo lote depois da publicação do armazém comum.
   * Nula enquanto a leitura não chegou ao fim (parou num limite ou falhou).
   */
  pendingCompletion: () => (() => Promise<void>) | null;
}

/**
 * O trabalho de uma janela municipal dentro de uma execução já aberta (a trava é de quem chama). Sem `shared`, abre,
 * publica e fecha o próprio armazém de contratos; com ele, grava no armazém do lote e deixa a conclusão pendente.
 */
export function municipalHistoryWork(
  context: CollectorContext,
  window: MunicipalWindow,
  dataset: MunicipalDataset,
  deadlineAt = Number.POSITIVE_INFINITY,
  refresh?: MunicipalRefreshCheckpoint,
  shared?: SharedContractStore,
): MunicipalHistoryWork {
  let requests = 0;
  let completion: (() => Promise<void>) | null = null;
  const run = async (tally: RunTally, archive: RunArchive, runId: number): Promise<void> => {
    let deadlineReached = false;
    const countedFetch: typeof fetch = async (input, init) => {
      const remaining = deadlineAt - context.now().getTime();
      if (remaining <= 0) {
        deadlineReached = true;
        throw new Error('Prazo da janela municipal atingido.');
      }
      const deadlineSignal = remaining < 30_000 ? AbortSignal.timeout(Math.ceil(remaining)) : undefined;
      const signal = deadlineSignal && init?.signal ? AbortSignal.any([deadlineSignal, init.signal]) : deadlineSignal ?? init?.signal;
      requests += 1;
      try {
        const response = await fetch(input, { ...init, signal });
        if (!response.ok && response.status !== 304) tally.details['sourceUnavailable'] = { status: response.status, retry: 'next-round' };
        const contentLength = response.headers.get('content-length');
        if (response.ok && contentLength && /^\d+$/.test(contentLength)) {
          tally.addDetailCount('sourceContentLengthBytes', Number(contentLength));
        }
        return response;
      } catch (error) {
        deadlineReached = !!deadlineSignal?.aborted;
        if (!deadlineReached) {
          tally.details['sourceUnavailable'] = { reason: error instanceof Error ? error.name : 'request', retry: 'next-round' };
        }
        throw error;
      }
    };
    Object.assign(tally.details, {
      operation: refresh ? REFRESH_OPERATION : HISTORY_OPERATION,
      cadenceMinutes: refresh?.cadenceMinutes,
      failedAttempts: refresh ? (refresh.failedAttempts ?? 0) + 1 : undefined,
      source: window.source,
      window: municipalWindowKey(window),
      municipality: window.municipality.code,
      year: window.year,
      dataset,
      completed: false,
      coverage: 'municipal',
    });
    const seen = new Map<string, string>();
    const baseArchive = ARCHIVES[window.source][dataset];
    let store: RunContractStore | undefined;
    let version: SourceVersion | undefined;
    let unchanged = false;
    let readingSource = false;
    try {
      if (!context.storage) throw new Error('Configure o R2 para persistir o acervo bruto da fonte municipal.');
      const archiveRows = async (rows: SourceRow[]) => {
        if (rows.length === 0) return;
        await archive.append(baseArchive, dataset === 'contracts' || window.source === MunicipalSource.TceRs
          ? rows.map(scrubSupplierDocument) : rows, { scope: municipalWindowKey(window) });
      };
      readingSource = true;
      for await (const page of readMunicipalSource(window, dataset, countedFetch, {
        previousVersion: refresh?.version,
        onVersion: (next, unchangedVersion) => { version = next; unchanged = unchangedVersion; },
        onAdjustment: (detail, amount) => tally.addDetailCount(detail, amount),
      })) {
        readingSource = false;
        const stoppedBy = await collectionStopReason(context, deadlineAt, store?.canContinue ?? true);
        if (stoppedBy) {
          tally.addError({ kind: stoppedBy, dataset });
          return;
        }
        tally.recordsRead += page.length;
        const accept = (key: string | undefined, hash: string | undefined): boolean => {
          if (key === undefined || hash === undefined) {
            tally.addDetailCount('rejected', 1);
            return false;
          }
          const previous = seen.get(key);
          if (previous !== undefined) {
            tally.addDetailCount(previous === hash ? 'duplicates' : 'rejected', 1);
            return false;
          }
          seen.set(key, hash);
          return true;
        };
        if (dataset === 'notices') {
          if (!refresh) await archiveRows(page);
          const rawById = new Map<string, SourceRow>();
          const notices = page.flatMap((raw) => {
            const mapped = mapMunicipalNotice(window, raw);
            if (!accept(mapped?.nativeId, mapped?.row.payloadHash) || !mapped) return [];
            rawById.set(mapped.nativeId, raw);
            return [mapped];
          });
          const result = await upsertMunicipalNotices(context.db, window.source, notices, refresh ? async (ids) => {
            await archiveRows(ids.map((id) => rawById.get(id)!));
            await flushArchiveOrAbort(archive);
          } : undefined);
          tally.addDetailCount('accepted', notices.length);
          tally.newCount += result.inserted;
          tally.updatedCount += result.updated;
        } else {
          const rawByKey = new Map<string, SourceRow>();
          const contracts = page.flatMap((raw) => {
            const mapped = mapMunicipalContract(window, raw);
            if (!accept(mapped?.pncpControlNumber, mapped?.payloadHash) || !mapped) return [];
            rawByKey.set(mapped.pncpControlNumber, raw);
            return [{ row: mapped, officialControlNumber: municipalPncpContractNumber(window.source, raw) }];
          });
          tally.addDetailCount('accepted', contracts.length);
          if (contracts.length > 0) store ??= shared ? await shared.get() : await RunContractStore.open(context, tally, runId, brasiliaDate(context.now()));
          const matches = await store?.writer.findMunicipalContractMatches(contracts);
          if (matches?.size) tally.addDetailCount('pncpDuplicates', matches.size);
          if (!refresh) {
            const matchByRaw = new Map<SourceRow, string>();
            for (const [key, pncp] of matches ?? []) {
              const raw = rawByKey.get(key);
              if (raw) matchByRaw.set(raw, pncp);
            }
            await archiveRows(page.map((raw) => {
              const pncp = matchByRaw.get(raw);
              return pncp ? { ...raw, contratoPncpCorrespondente: pncp } : raw;
            }));
          }
          if (store && contracts.length > 0) {
            const linkedCeContracts = window.source === MunicipalSource.TceCe
              ? contracts.filter(({ row, officialControlNumber }) => officialControlNumber !== null
                && matches?.get(row.pncpControlNumber) === officialControlNumber)
              : [];
            const linkedStates = linkedCeContracts.length ? await store.writer.readStates(linkedCeContracts.flatMap(({ row, officialControlNumber }) =>
              [row.pncpControlNumber, officialControlNumber!])) : null;
            const remaining = contracts.flatMap(({ row, officialControlNumber }) => {
              if (!matches?.has(row.pncpControlNumber)) return [row];
              if (!officialControlNumber || !linkedStates?.has(row.pncpControlNumber)) return [];
              const official = linkedStates.get(officialControlNumber);
              return [{
                ...row,
                amendments: official?.amendments ?? null,
                amendmentsReference: official?.amendmentsReference ?? null,
                expiresOn: official?.expiresOn ?? row.expiresOn,
              }];
            });
            const result = await store.writer.upsert(remaining);
            if (refresh) await archiveRows([...result.changedKeys].map((key) => rawByKey.get(key)!));
            tally.newCount += result.insertedCount;
            tally.updatedCount += result.updatedCount;
          }
        }
        readingSource = true;
      }
      readingSource = false;
      const complete = async () => {
        tally.incomplete = Number(tally.details['rejected'] ?? 0) > 0;
        tally.details['completed'] = !tally.incomplete;
        if (!tally.incomplete) {
          if (refresh) tally.details['failedAttempts'] = 0;
          tally.details['sourceVersion'] = version;
          tally.details['sourceRecords'] = unchanged ? refresh?.records : tally.recordsRead;
          if (unchanged) tally.details['unchangedVersion'] = true;
        }
      };
      if (shared) {
        // Os brutos desta janela vão ao R2 antes da publicação do armazém comum, como na publicação de uma janela só.
        await flushArchiveOrAbort(archive);
        completion = complete;
      } else if (store) {
        await store.publish(archive, complete);
        await refreshDueMunicipalRecords(context, store.writer, tally, deadlineAt);
      } else {
        await archive.flush();
        if ((archive.summary()?.failures ?? 0) === 0) await complete();
      }
    } catch (error) {
      if (deadlineReached || (readingSource && context.now().getTime() >= deadlineAt)) {
        tally.addError({ kind: 'time', dataset });
        return;
      }
      if (readingSource) tally.details['sourceUnavailable'] ??= { reason: 'invalid-response', retry: 'next-round' };
      throw error;
    } finally {
      if (!shared) await store?.close();
    }
  };
  return { run, requestCount: () => requests, pendingCompletion: () => completion };
}

export async function readMunicipalHistoryQueue(context: CollectorContext, queue: readonly MunicipalWindow[]) {
  if (queue.length === 0) return [];
  const { attempts, confirmed } = await readMunicipalProgress(context.db, {
    windows: queue.map(municipalWindowKey), operation: HISTORY_OPERATION,
  });
  const attemptByKey = new Map(attempts.map((row) => [`${row.window}/${row.dataset}`, row]));
  const confirmedByKey = new Map(confirmed.map((row) => [`${row.window}/${row.dataset}`, row]));
  return queue.flatMap((window) => MUNICIPAL_DATASETS.map((dataset) => {
    const key = `${municipalWindowKey(window)}/${dataset}`;
    const attempt = attemptByKey.get(key);
    return { window, dataset, key, confirmed: confirmedByKey.get(key), lastAttempt: attempt?.id ?? 0,
      sourceUnavailable: attempt?.details['sourceUnavailable'] };
  }));
}

export async function runQueuedMunicipalHistory(context: CollectorContext, deadlineAt: number): Promise<RunOutcome> {
  if (context.now().getTime() >= deadlineAt) return { skipped: true, reason: 'Sem tempo para as fontes municipais' };
  const queue = await readMunicipalHistoryQueue(context, context.config.municipalHistory ?? []);
  const pending = queue.filter(({ confirmed }) => !confirmed).sort((a, b) => a.lastAttempt - b.lastAttempt)[0];
  return pending ? runMunicipalHistory(context, pending.window, pending.dataset, deadlineAt) :
    { skipped: true, reason: 'Sem janelas de fontes municipais pendentes' };
}
