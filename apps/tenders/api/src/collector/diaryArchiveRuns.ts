import { setTimeout as delay } from 'node:timers/promises';
import { statfs } from 'node:fs/promises';
import { freemem, tmpdir } from 'node:os';
import { diaryArchiveOf, DIARY_ORIGINALS, DIARY_WORK, type DiaryArchive } from '../contractStore/diaryArchives';
import { publishMunicipalCatalog, readMunicipalCatalog } from '../contractStore/municipalRecords';
import type { ObjectStorage } from '../objectStorage';
import { brasiliaDate } from './dates';
import { payloadHash } from './mapping';
import {
  attachNoticeDiary, chooseDiaryContract, createDiaryNotice, diaryOriginNotice, diaryTarget, findDiaryNotice,
  loadDiaryPncpContract, newDiaryContract, officialControls, primaryReference, publishContractDiary,
} from './diaryPublication';
import type { DiaryEvidence } from './diaryEvidence';
import { readDiaryArchive, readScannedDiaryPage, type DiaryExtraction } from './diaryRead';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { normalizedContractNumber } from './municipalRecordIngest';
import { errorMessage as describeError } from './logger';
import { requireStorage, RunContractStore } from './runContractStore';
import { withCollectionRun, type CollectorContext } from './runs';

const MAX_ACTS_PER_FILE = 80;
const DAY_MS = 24 * 60 * 60_000;
const REVIEW_DELAY = DAY_MS;
const MAX_REVIEW_DELAY = 30 * DAY_MS;
const RETRY_DELAY = 5 * 60_000;
/** Atos que só esperam uma trava (a da coleta ou a de contratos): voltam depois disso, sem prender a edição. */
const LOCK_RETRY_DELAY = 30 * 60_000;
const PENDING_RETRY = 'Tentativa pendente: ';
const LOCK_WAIT = 'Aguardando trava: ';
const UNLINKED_NOTICE = 'Edital, referência ou PDF ainda sem vínculo confirmado.';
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
  /** Revisões seguidas sem novo vínculo (espaça a próxima revisão). Ausente nos progressos antigos. */
  reviews?: number;
}

/** Espera até rever uma edição com atos ainda sem correspondência: 1, 2, 4... dias, até 30. */
export function reviewDelayMs(reviews: number): number {
  return Math.min(MAX_REVIEW_DELAY, REVIEW_DELAY * 2 ** Math.max(0, Math.min(reviews, 10)));
}

/** Próxima passada da edição, pelo que ficou pendente nos atos. */
export function nextDiaryPass(input: {
  complete: boolean; cycleEnded: boolean; failures: string[]; reviews: number; linkedNow: boolean;
}): { delayMs: number; reviews: number } {
  if (input.complete) return { delayMs: 0, reviews: 0 };
  const reviews = input.linkedNow ? 0 : input.reviews;
  if (!input.cycleEnded) return { delayMs: 0, reviews };
  if (input.failures.some((reason) => reason.startsWith(PENDING_RETRY))) return { delayMs: RETRY_DELAY, reviews };
  if (input.failures.some((reason) => reason.startsWith(LOCK_WAIT))) return { delayMs: LOCK_RETRY_DELAY, reviews };
  return { delayMs: reviewDelayMs(reviews), reviews: reviews + 1 };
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
  const linkedBefore = incorporated.size;
  // Trava ocupada por outra coleta (o PNCP): só os atos que precisam dela ficam para depois.
  let lockBusy = false;
  /** Atos de um grupo que não terminaram porque a execução sob trava não rodou ou falhou. */
  const pendLocked = (acts: DiaryEvidence[], outcome: { skipped?: boolean; status?: string }) => {
    for (const act of acts) {
      if (incorporated.has(act.code)) continue;
      if (outcome.skipped) fail(act.code, LOCK_WAIT + 'outra coleta em execução.');
      else if (!progress.failures[act.code]?.startsWith(PENDING_RETRY)) fail(act.code, PENDING_RETRY + 'a execução foi interrompida.');
    }
  };
  const eligible = batch.filter((act) => {
    if (conflicts.has(act.code) || !diaryTarget(act)) { fail(act.code, 'Identidade ou tipo de ato pendente de conferência.'); return false; }
    return true;
  });
  const notices = eligible.filter((act) => diaryTarget(act) === 'edital');
  const contracts = eligible.filter((act) => diaryTarget(act) === 'contrato');

  if (notices.length) {
    // Vínculo a edital que já existe: sem a trava da coleta. A lista de arquivos do edital no R2
    // fica protegida pela trava do acervo, que este processo já segura.
    const toCreate: DiaryEvidence[] = [];
    for (const act of notices) {
      signal.throwIfAborted();
      try {
        const found = await findDiaryNotice(context.db, act);
        if (found.id !== null) {
          if (await attachNoticeDiary(storage, archive, extraction.bytes, act, found.id)) mark(act.code);
          else fail(act.code, UNLINKED_NOTICE);
        } else if (found.creatable) toCreate.push(act);
        else fail(act.code, UNLINKED_NOTICE);
      } catch (error) { fail(act.code, PENDING_RETRY + errorMessage(error)); }
    }
    // Edital municipal novo: grava um edital que o PNCP poderia gravar junto, então exige a trava da coleta.
    if (toCreate.length) {
      const outcome = await withCollectionRun(context, 'MANUAL', COLLECTOR_LOCK_KEYS.collection, async (tally) => {
        for (const act of toCreate) {
          signal.throwIfAborted();
          tally.recordsRead++;
          try {
            const id = await createDiaryNotice(context.db, act);
            if (id !== null && await attachNoticeDiary(storage, archive, extraction.bytes, act, id)) mark(act.code);
            else fail(act.code, UNLINKED_NOTICE);
          } catch (error) { fail(act.code, PENDING_RETRY + errorMessage(error)); }
        }
        tally.incomplete = toCreate.some((act) => !incorporated.has(act.code));
      });
      if (outcome.skipped) lockBusy = true;
      if (outcome.skipped || outcome.status === 'FALHA') pendLocked(toCreate, outcome);
    }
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
    if (outcome.skipped || outcome.status === 'FALHA') pendLocked(contracts, outcome);
  }

  progress.incorporated = [...incorporated];
  progress.examined = extraction.acts.length;
  // A edição avança mesmo com trava ocupada: os atos que esperam a trava voltam na próxima passada.
  progress.cursor = Math.min(extraction.acts.length, progress.cursor + MAX_ACTS_PER_FILE);
  progress.reasons = [
    ...(extraction.invalid ? [`${extraction.invalid} atos com metadados incompletos`] : []),
    ...(extraction.unreadablePages.length ? [`${extraction.unreadablePages.length} páginas aguardam leitura ou OCR`] : []),
    ...(archive.format === 'pdf' && !extraction.acts.length ? ['A edição não produziu atos identificáveis. Conferir a extração da fonte.'] : []),
  ];
  const complete = progress.cursor >= extraction.acts.length && !progress.reasons.length
    && incorporated.size === new Set(extraction.acts.map((act) => act.code)).size;
  const cycleEnded = progress.cursor >= extraction.acts.length;
  if (!complete && cycleEnded) progress.cursor = 0;
  const next = nextDiaryPass({ complete, cycleEnded, failures: Object.values(progress.failures), reviews: progress.reviews ?? 0,
    linkedNow: incorporated.size > linkedBefore });
  progress.reviews = next.reviews;
  progress.retryAt = Date.now() + next.delayMs;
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
