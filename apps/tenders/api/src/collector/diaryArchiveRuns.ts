import { setTimeout as delay } from 'node:timers/promises';
import { statfs } from 'node:fs/promises';
import { freemem, tmpdir } from 'node:os';
import { diaryArchiveOf, DIARY_ORIGINALS, DIARY_WORK, type DiaryArchive } from '../contractStore/diaryArchives';
import { publishMunicipalCatalog, readMunicipalCatalog } from '../contractStore/municipalRecords';
import type { ObjectStorage } from '../objectStorage';
import { brasiliaDate } from './dates';
import { payloadHash } from './mapping';
import {
  chooseDiaryContract, diaryOriginNotice, diaryTarget, loadDiaryPncpContract, newDiaryContract, officialControls,
  primaryReference, publishContractDiary, publishNoticeDiary,
} from './diaryPublication';
import { readDiaryArchive, readScannedDiaryPage, type DiaryExtraction } from './diaryRead';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { normalizedContractNumber } from './municipalRecordIngest';
import { errorMessage as describeError } from './logger';
import { requireStorage, RunContractStore } from './runContractStore';
import { withCollectionRun, type CollectorContext } from './runs';

const MAX_ACTS_PER_FILE = 80;
const REVIEW_DELAY = 24 * 60 * 60_000;
const RETRY_DELAY = 5 * 60_000;
const UNSUPPORTED_ARCHIVE = 'Formato ou origem do arquivo ainda sem adaptador.';
const scheduling = new WeakMap<ObjectStorage, {
  seen: Set<string>; recent: Set<string>; active: Set<string>; retryAt: Map<string, number>; cursor: number;
}>();

interface DiaryProgress {
  key: string;
  examined: number;
  cursor: number;
  incorporated: string[];
  failures: Record<string, string>;
  reasons: string[];
  retryAt: number;
}

export interface DiaryRunOptions {
  maxFiles: number;
  state?: string;
  from?: string;
  to?: string;
  apply: boolean;
  follow: boolean;
  retryPending: boolean;
  ocr: boolean;
}

const itemId = (key: string) => payloadHash(key);
const processedKey = (key: string) => `${DIARY_WORK}concluidos/${itemId(key)}.json`;
const progressKey = (key: string) => `${DIARY_WORK}progresso/${itemId(key)}.json`;
const extractionIdentity = (archive: DiaryArchive) => payloadHash([archive.publisher, archive.state, archive.date, archive.sha256]);
const extractionKey = (archive: DiaryArchive) => `${DIARY_WORK}extraidos/${extractionIdentity(archive)}.json`;

async function readJson<T>(storage: ObjectStorage, key: string): Promise<T | null> {
  const raw = await storage.getObject(key, AbortSignal.timeout(60_000));
  return raw === null ? null : JSON.parse(Buffer.from(raw).toString('utf8')) as T;
}

async function putJson(storage: ObjectStorage, key: string, data: unknown) {
  await storage.putObject(key, Buffer.from(JSON.stringify(data)), 'application/json', { cacheControl: 'private, no-store' });
}

function freshProgress(key: string): DiaryProgress {
  return { key, examined: 0, cursor: 0, incorporated: [], failures: {}, reasons: [], retryAt: 0 };
}

const MAX_ERROR_LENGTH = 1_000;

/** Mensagem com a causa do banco (o Drizzle guarda o motivo real em cause), limitada para o progresso no R2. */
function errorMessage(error: unknown) {
  return error instanceof Error ? describeError(error).slice(0, MAX_ERROR_LENGTH) : 'Falha de processamento';
}

async function extract(storage: ObjectStorage, archive: DiaryArchive, ocr: boolean, signal: AbortSignal) {
  const key = extractionKey(archive);
  const identity = extractionIdentity(archive);
  const saved = await readJson<{ identity: string; extraction: DiaryExtraction }>(storage, key);
  if (saved?.identity === identity && (!ocr || !saved.extraction.unreadablePages.length)) return saved.extraction;
  const extraction = await readDiaryArchive(storage, archive, AbortSignal.any([signal, AbortSignal.timeout(15 * 60_000)]),
    ocr ? readScannedDiaryPage : undefined, saved?.identity === identity ? saved.extraction : undefined);
  await putJson(storage, key, { identity, extraction });
  return extraction;
}

async function incorporate(
  context: CollectorContext, storage: ObjectStorage, archive: DiaryArchive, extraction: DiaryExtraction, progress: DiaryProgress,
  signal: AbortSignal,
) {
  const incorporated = new Set(progress.incorporated);
  const conflicts = new Set(extraction.conflicted);
  const batch = extraction.acts.slice(progress.cursor, progress.cursor + MAX_ACTS_PER_FILE).filter((act) => !incorporated.has(act.code));
  const fail = (code: string, reason: string) => { progress.failures[code] = reason; };
  const mark = (code: string) => { incorporated.add(code); delete progress.failures[code]; };
  let waitingForLock = false;
  // Trava ocupada por outra coleta (o PNCP): o ato fica para depois, sem falha.
  let lockBusy = false;
  const eligible = batch.filter((act) => {
    if (conflicts.has(act.code) || !diaryTarget(act)) { fail(act.code, 'Identidade ou tipo de ato pendente de conferência.'); return false; }
    return true;
  });
  const notices = eligible.filter((act) => diaryTarget(act) === 'edital');
  const contracts = eligible.filter((act) => diaryTarget(act) === 'contrato');

  if (notices.length) {
    const outcome = await withCollectionRun(context, 'MANUAL', COLLECTOR_LOCK_KEYS.collection, async (tally) => {
      for (const act of notices) {
        signal.throwIfAborted();
        tally.recordsRead++;
        try {
          if (await publishNoticeDiary(context.db, storage, archive, extraction.bytes, act)) mark(act.code);
          else fail(act.code, 'Edital, referência ou PDF ainda sem vínculo confirmado.');
        } catch (error) { fail(act.code, 'Tentativa pendente: ' + errorMessage(error)); }
      }
      tally.incomplete = notices.some((act) => !incorporated.has(act.code));
    });
    if (outcome.skipped) lockBusy = true;
    if (outcome.skipped || outcome.status === 'FALHA') waitingForLock = true;
  }

  if (contracts.length) {
    const outcome = await withCollectionRun(context, 'MANUAL', COLLECTOR_LOCK_KEYS.contracts, async (tally, raw, runId) => {
      const store = await RunContractStore.open(context, tally, runId, brasiliaDate(context.now()));
      try {
        const current = await readMunicipalCatalog(storage);
        const mutable = new Map(current.records.map((record) => [record.contractKey, record]));
        const keys = [...new Set(contracts.flatMap((act) => officialControls(act, 'contrato')))];
        const references = contracts.flatMap((act) => {
          const ref = primaryReference(act, 'contrato');
          return act.cityCode && ref ? [{ city: act.cityCode, number: ref.number, year: ref.year }] : [];
        });
        const candidates = await store.writer.readDiaryEvidenceTargets(keys, references);
        const confirmed: string[] = [];
        const expiryChanges = new Map<string, string>();
        for (const act of contracts) {
          signal.throwIfAborted();
          tally.recordsRead++;
          try {
            let target = chooseDiaryContract(act, candidates);
            if (!target) {
              // Multiple matches are unresolved, even when the document would otherwise support a new record.
              const ref = primaryReference(act, 'contrato');
              const compatible = candidates.some((candidate) => officialControls(act, 'contrato').includes(candidate.numero_controle_pncp)
                || (ref && candidate.ano_contrato === ref.year && candidate.municipio_ibge === act.cityCode
                  && candidate.numero_contrato && normalizedContractNumber(candidate.numero_contrato).replace(/\./g, '') === ref.number));
              const row = compatible ? null : officialControls(act, 'contrato').length ? await loadDiaryPncpContract(act) : newDiaryContract(act);
              if (row) {
                if (!row.purchaseControlNumber && row.pncpControlNumber.startsWith('municipal-')) {
                  row.purchaseControlNumber = await diaryOriginNotice(context.db, act);
                }
                const change = await store.writer.upsert([row]);
                tally.newCount += change.insertedCount;
                tally.updatedCount += change.updatedCount;
                target = row;
                candidates.push(...await store.writer.readDiaryEvidenceTargets([row.pncpControlNumber], []));
              }
            }
            if (!target) { fail(act.code, 'Contrato sem correspondência única.'); continue; }
            const stored = act.kind !== 'contrato' ? (await store.writer.readStates([target.pncpControlNumber])).get(target.pncpControlNumber) : undefined;
            const record = await publishContractDiary(storage, archive, extraction.bytes, act, target,
              mutable.get(target.pncpControlNumber), stored?.amendments);
            if (!record) { fail(act.code, 'Documento ou termo contratual pendente de conferência.'); continue; }
            mutable.set(record.contractKey, record);
            if (act.termEnd && act.kind !== 'contrato') {
              const fields = record.terms.filter((term) => term.effectiveUntil && (term.signedAt || term.publishedAt))
                .sort((a, b) => (b.signedAt ?? b.publishedAt!).localeCompare(a.signedAt ?? a.publishedAt!));
              const latest = fields[0];
              const pncpLatest = stored?.amendments?.reduce((date, term) => term.signedAt && term.signedAt > date ? term.signedAt : date, '') ?? '';
              if (stored && latest?.effectiveUntil && latest.effectiveUntil !== stored.expiresOn &&
                (record.contractKey.startsWith('municipal-') || (stored.amendments && latest.signedAt && latest.signedAt >= pncpLatest))) {
                expiryChanges.set(record.contractKey, latest.effectiveUntil);
              }
            }
            confirmed.push(act.code);
          } catch (error) { fail(act.code, 'Tentativa pendente: ' + errorMessage(error)); }
        }
        if (expiryChanges.size) await store.writer.saveDiaryExpiry([...expiryChanges].map(([key, expiresOn]) => ({ key, expiresOn })));
        if (tally.newCount || tally.updatedCount || expiryChanges.size) await store.publish(raw);
        if (confirmed.length) {
          await publishMunicipalCatalog(storage, [...mutable.values()]);
          for (const code of confirmed) mark(code);
        }
        tally.incomplete = contracts.some((act) => !incorporated.has(act.code));
      } finally {
        await store.close();
      }
    });
    if (outcome.skipped) lockBusy = true;
    if (outcome.skipped || outcome.status === 'FALHA') waitingForLock = true;
  }

  progress.incorporated = [...incorporated];
  progress.examined = extraction.acts.length;
  if (!waitingForLock) progress.cursor = Math.min(extraction.acts.length, progress.cursor + MAX_ACTS_PER_FILE);
  progress.reasons = [
    ...(extraction.invalid ? [`${extraction.invalid} atos com metadados incompletos`] : []),
    ...(extraction.unreadablePages.length ? [`${extraction.unreadablePages.length} páginas aguardam leitura ou OCR`] : []),
    ...(archive.format === 'pdf' && !extraction.acts.length ? ['A edição não produziu atos identificáveis. Conferir a extração da fonte.'] : []),
  ];
  const complete = progress.cursor >= extraction.acts.length && !progress.reasons.length
    && incorporated.size === new Set(extraction.acts.map((act) => act.code)).size;
  const cycleEnded = progress.cursor >= extraction.acts.length;
  if (!complete && cycleEnded) progress.cursor = 0;
  const retry = Object.values(progress.failures).some((reason) => reason.startsWith('Tentativa pendente:'));
  progress.retryAt = Date.now() + (complete ? 0 : waitingForLock ? RETRY_DELAY : cycleEnded ? (retry ? RETRY_DELAY : REVIEW_DELAY) : 0);
  return { complete, lockBusy };
}

export async function runDiaryArchiveCycle(context: CollectorContext, options: DiaryRunOptions, signal: AbortSignal) {
  const storage = requireStorage(context);
  const [keys, confirmed, pending] = await Promise.all([
    storage.listKeys(DIARY_ORIGINALS), storage.listKeys(`${DIARY_WORK}concluidos/`), storage.listKeys(`${DIARY_WORK}progresso/`),
  ]);
  const done = new Set(confirmed);
  const begun = new Set(pending);
  const archives = [...new Set(keys)].sort((a, b) =>
    (diaryArchiveOf(a)?.date ?? '').localeCompare(diaryArchiveOf(b)?.date ?? '') || a.localeCompare(b)).filter((key) => {
    const archive = diaryArchiveOf(key);
    if (!archive) return !options.state && !options.from && !options.to;
    return (!options.state || archive.state === options.state) && (!options.from || archive.date >= options.from)
      && (!options.to || archive.date <= options.to);
  });
  const remaining = archives.filter((key) => !done.has(processedKey(key)));
  const totals = { objects: archives.length, confirmed: archives.length - remaining.length, pending: remaining.length,
    started: 0, completed: 0, reviewed: 0, failed: 0, linked: 0, waitingResources: false, waitingLock: false };
  if (!options.apply) return totals;
  let schedule = scheduling.get(storage);
  if (!schedule) {
    schedule = { seen: new Set(archives), recent: new Set(), active: new Set(), retryAt: new Map(), cursor: 0 };
    scheduling.set(storage, schedule);
  }
  for (const key of remaining) if (!schedule.seen.has(key)) schedule.recent.add(key);
  schedule.seen = new Set(archives);
  const recent = remaining.filter((key) => schedule.recent.has(key));
  const active = remaining.filter((key) => schedule.active.has(key) && !schedule.recent.has(key));
  const unknown = remaining.filter((key) => !begun.has(progressKey(key)) && !schedule.recent.has(key));
  const old = remaining.filter((key) => begun.has(progressKey(key)) && !schedule.active.has(key) && !schedule.recent.has(key));
  const offset = old.length ? schedule.cursor % old.length : 0;
  const deferred = [...old.slice(offset), ...old.slice(0, offset)];
  const ordered: string[] = [];
  for (let index = 0; index < Math.max(recent.length, active.length, unknown.length, deferred.length); index++) {
    for (const queue of [recent, active, unknown, deferred]) if (queue[index]) ordered.push(queue[index]!);
  }
  let inspectedPending = 0;
  for (const key of ordered) {
    if (totals.started >= options.maxFiles || signal.aborted) break;
    if (context.resourceBudget) {
      const disk = await statfs(tmpdir());
      if (freemem() < 1050 * 1024 ** 2 || disk.bavail * disk.bsize < 6_700_000_000) {
        totals.waitingResources = true;
        break;
      }
    }
    if (!options.retryPending && (schedule.retryAt.get(key) ?? 0) > Date.now()) continue;
    if (begun.has(progressKey(key)) && !schedule.active.has(key) && !schedule.recent.has(key)) {
      if (inspectedPending >= 8 * options.maxFiles) continue;
      inspectedPending++;
      schedule.cursor++;
    }
    const progress = begun.has(progressKey(key)) ? await readJson<DiaryProgress>(storage, progressKey(key)) ?? freshProgress(key) : freshProgress(key);
    if (progress.key !== key) throw new Error('A reserva do acervo diverge do original.');
    const archive = diaryArchiveOf(key);
    const nowSupported = archive && progress.reasons.includes(UNSUPPORTED_ARCHIVE);
    if (!options.retryPending && !nowSupported && progress.retryAt > Date.now()) {
      schedule.retryAt.set(key, progress.retryAt);
      continue;
    }
    totals.started++;
    try {
      if (!archive) {
        progress.reasons = [UNSUPPORTED_ARCHIVE];
        progress.retryAt = Date.now() + REVIEW_DELAY;
        totals.reviewed++;
      } else {
        const extraction = await extract(storage, archive, options.ocr, signal);
        const previous = progress.incorporated.length;
        const { complete, lockBusy } = await incorporate(context, storage, archive, extraction, progress, signal);
        if (lockBusy) totals.waitingLock = true;
        totals.linked += progress.incorporated.length - previous;
        if (complete) {
          await putJson(storage, processedKey(key), { ...progress, completedAt: new Date().toISOString() });
          totals.completed++;
          schedule.recent.delete(key);
          schedule.active.delete(key);
          schedule.retryAt.delete(key);
        } else totals.reviewed++;
      }
    } catch (error) {
      progress.reasons = [errorMessage(error)];
      progress.retryAt = Date.now() + RETRY_DELAY;
      totals.failed++;
      context.logger.warn('Original do diário pendente', { key, error: errorMessage(error) });
    }
    await putJson(storage, progressKey(key), progress);
    schedule.retryAt.set(key, progress.retryAt);
    if (progress.cursor > 0 && progress.retryAt <= Date.now()) schedule.active.add(key);
    else schedule.active.delete(key);
    if (progress.retryAt > Date.now()) schedule.recent.delete(key);
  }
  return totals;
}

export async function runDiaryArchives(context: CollectorContext, options: DiaryRunOptions, signal: AbortSignal) {
  const lock = options.apply ? await tryAcquireCollectorLock(context.pool, COLLECTOR_LOCK_KEYS.diaryArchives) : null;
  if (options.apply && !lock) throw new Error('O processamento do acervo já está em execução.');
  try {
    do {
      signal.throwIfAborted();
      const result = await runDiaryArchiveCycle(context, options, signal);
      context.logger.info('Situação da incorporação dos diários', result);
      if (!options.follow || signal.aborted) return result;
      await delay(result.started ? 10_000 : 60_000, undefined, { signal });
    } while (!signal.aborted);
  } finally {
    await lock?.release();
  }
}
