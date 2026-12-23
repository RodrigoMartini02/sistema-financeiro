import type { Pool } from 'pg';
import { and, eq, ne, sql } from 'drizzle-orm';
import { isCoveredSphere } from '../config/coverage';
import { tenderCollectionRuns, type CollectionRunDetails } from '../db/schema';
import { TENDER_MODALITY_IDS, type CollectionRunStatus, type CollectionRunType } from '../domains';
import { readManifest } from '../contractStore/manifest';
import type { ObjectStorage } from '../objectStorage';
import { ARCHIVE_DATASETS, RunArchive } from './archive';
import type { ComprasGovClient } from './comprasGovClient';
import { collectionScope, type CollectorConfig } from './config';
import type { TendersDb } from './database';
import { addCalendarDays, brasiliaDate, brasiliaDateTime, toPncpDate } from './dates';
import { readFederalProgress } from './federalProgress';
import { notifyExpiringDocuments } from './documentNotifications';
import { errorMessage, type CollectorLogger } from './logger';
import { mapPncpRecord, type TenderNoticeRow } from './mapping';
import { notifyChangedNotices, notifyNewNotices, notifyNewNoticesCollectedSince, notifyUpcomingDeadlines } from './notifications';
import { PNCP_UNAVAILABLE, PncpRequestError, pncpQueryIssue, type PncpClient, type PncpEndpoint, type PncpQueryIssue, type PncpQueryParams } from './pncpClient';
import {
  firstMissingDay, interleaveQueryWindows, isOpenDayWindow, nextDailyQueryWindow, PAGINATION_RETRIES, pendingQueryWindows, queryWindowSettled,
  readRetryingPagination, recordedQueryWindows, remainingQueryTime, splitQueryWindow, splitSlowQueryWindows, type QueryWindow,
  type RecordedQueryWindow,
} from './queryWindows';
import type { CollectorResourceBudget } from './resourceBudget';
import { markSourceOutage } from './sourceErrors';
import { DB_RETRY_DELAYS_MS, markDatabaseDrop, withDbRetry } from './dbRetry';
import {
  COLLECTOR_LOCK_KEYS,
  finishCollectionRun,
  readCollectionStatus,
  refreshSweepHeartbeat,
  startCollectionRun,
  SWEEP_HEARTBEAT_INTERVAL_MS,
  SWEEP_TIMEOUT_MS,
  tryAcquireCollectorLock,
  upsertNoticePage,
  type CollectionRunSummary,
} from './repository';

// Orquestração das execuções do coletor: varredura, incremental, coleta
// manual, lembretes, limpeza e reprocessamento. Cada execução fica registrada
// em licitacoes.coleta_execucao, com o resumo do arquivo bruto quando passa
// por ele (archive.ts).

/** Motivo da execução pulada porque outra execução segura a mesma trava do banco. */
export const COLLECTOR_LOCK_BUSY = 'coleta já em execução';

/**
 * Gravação do registro da execução (coleta_execucao): numa queda curta do banco, tenta de novo com as esperas da fila,
 * em vez de perder a etapa ou deixar o registro eternamente em execução. Objeto para os testes trocarem as funções.
 */
export const runRecords = {
  start: startCollectionRun,
  finish: finishCollectionRun,
  delaysMs: DB_RETRY_DELAYS_MS,
};

export interface CollectorContext {
  db: TendersDb;
  pool: Pool;
  /** Consulta de contratações (editais). */
  pncp: PncpClient;
  /** Consulta de contratos, com o tamanho de página dos contratos. */
  contractsPncp: PncpClient;
  /** Termos dos contratos na API principal, com ritmo próprio (PNCP_TERMS_INTERVAL_MS). */
  termsPncp: PncpClient;
  /** Resultados das licitações no Compras.gov.br, com ritmo próprio (COMPRASGOV_REQUEST_INTERVAL_MS). */
  comprasGov: ComprasGovClient;
  /** R2 (arquivo bruto e armazém de contratos), na pasta do ambiente; null quando as variáveis do R2 não estão definidas. */
  storage: ObjectStorage | null;
  /** Pasta do disco onde a coleta de contratos mantém a cópia de trabalho do armazém. */
  contractWorkDirectory: string;
  /** Orçamento compartilhado da rotina; ausente em testes que não usam disco real. */
  resourceBudget?: CollectorResourceBudget;
  config: CollectorConfig;
  logger: CollectorLogger;
  now: () => Date;
}

export type RunOutcome =
  | { skipped: true; reason: string }
  | ({ skipped: false; runId: number } & CollectionRunSummary);

const MAX_ERROR_DETAILS = 50;
const DAILY_NOTICE_WINDOW_DAYS = 7;
const NOTICE_CHANGE_ENDPOINTS = ['publicacao', 'atualizacao'] as const;
const PNCP_RECOVERY_DELAY_MS = 15 * 60_000;
const NOTICE_RANGE_LIMIT_MS = 5 * 60_000;
const NOTICE_SINGLE_DAY_LIMIT_MS = 15 * 60_000;

export function deferPncpQueries(tally: RunTally, now: Date): void {
  tally.details['pncpRetryAfter'] = new Date(now.getTime() + PNCP_RECOVERY_DELAY_MS).toISOString();
}

export async function pncpQueriesDeferredUntil(context: CollectorContext, type: 'INCREMENTAL' | 'CONTRATOS_DIARIA'): Promise<string | undefined> {
  const deferredUntil = sql<string>`${tenderCollectionRuns.details}->>'pncpRetryAfter'`;
  const [run] = await context.db.select({ deferredUntil }).from(tenderCollectionRuns)
    .where(and(eq(tenderCollectionRuns.type, type), ne(tenderCollectionRuns.status, 'EXECUTANDO'),
      sql`${tenderCollectionRuns.details} @> ${JSON.stringify({ coverage: collectionScope(context.config) })}::jsonb`,
      sql`${deferredUntil} > ${context.now().toISOString()}`)).orderBy(sql`${deferredUntil} DESC`).limit(1);
  return run?.deferredUntil;
}

/** Contadores de uma execução. Erros vão para os detalhes até um limite, e o excedente só é contado. */
export class RunTally {
  recordsRead = 0;
  newCount = 0;
  updatedCount = 0;
  notificationCount = 0;
  errorCount = 0;
  incomplete = false;
  readonly details: CollectionRunDetails = {};
  private readonly errors: Array<Record<string, unknown>> = [];
  private omittedErrors = 0;

  constructor(private readonly requestsAtStart: number) {}

  /** Soma um contador nos detalhes (ex.: registros ignorados por motivo). */
  addDetailCount(key: string, amount: number): void {
    if (amount <= 0) {
      return;
    }
    const previous = typeof this.details[key] === 'number' ? this.details[key] : 0;
    this.details[key] = previous + amount;
  }

  addError(detail: Record<string, unknown>): void {
    this.errorCount += 1;
    if (this.errors.length < MAX_ERROR_DETAILS) {
      this.errors.push(detail);
      return;
    }
    this.omittedErrors += 1;
  }

  /** Uma etapa planejada pode ficar parcial mesmo sem erro, por exemplo ao chegar ao prazo. */
  resolveStatus(): CollectionRunStatus {
    if (this.errorCount === 0) {
      return this.incomplete ? 'PARCIAL' : 'SUCESSO';
    }
    return this.recordsRead > 0 ? 'PARCIAL' : 'FALHA';
  }

  summarize(status: CollectionRunStatus, requestsNow: number): CollectionRunSummary {
    return {
      status,
      requestCount: requestsNow - this.requestsAtStart,
      recordsRead: this.recordsRead,
      newCount: this.newCount,
      updatedCount: this.updatedCount,
      notificationCount: this.notificationCount,
      errorCount: this.errorCount,
      details: {
        ...this.details,
        ...(this.errors.length > 0 ? { errors: this.errors } : {}),
        ...(this.omittedErrors > 0 ? { omittedErrors: this.omittedErrors } : {}),
      },
    };
  }
}

/**
 * Uma execução registrada em coleta_execucao, com a trava da chave. A contagem
 * de requisições é a do cliente de editais; os contratos passam a soma dos deles.
 * O trabalho recebe o número da execução (a versão que o armazém de contratos
 * publica).
 * O arquivo bruto da execução recebe o que ela ler; o que sobrar na memória é
 * enviado no fim, mesmo depois de uma falha, e a falha no envio conta erro.
 */
export async function withCollectionRun(
  context: CollectorContext,
  type: CollectionRunType,
  lockKey: number,
  work: (tally: RunTally, archive: RunArchive, runId: number) => Promise<void>,
  requestCount: () => number = () => context.pncp.requestCount,
  sweepDeadline?: number,
  onSweepHeartbeat?: (runId: number) => void,
): Promise<RunOutcome> {
  const lock = await tryAcquireCollectorLock(context.pool, lockKey);
  if (!lock) {
    const reason = COLLECTOR_LOCK_BUSY;
    context.logger.warn('Execução não iniciada: coleta já em execução', { type });
    return { skipped: true, reason };
  }

  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let heartbeatUpdate: Promise<unknown> | undefined;
  try {
    const record = await openRunRecord(context, type, requestCount, sweepDeadline);
    const { runId, tally, archive } = record;
    if (sweepDeadline !== undefined) {
      onSweepHeartbeat?.(runId);
      heartbeatTimer = setInterval(() => {
        if (heartbeatUpdate) return;
        heartbeatUpdate = refreshSweepHeartbeat(context.db, runId).then((running) => {
          if (running) onSweepHeartbeat?.(runId);
        }).catch((error) => {
          context.logger.warn('Falha ao registrar o sinal da varredura', { runId, error });
        }).finally(() => { heartbeatUpdate = undefined; });
      }, SWEEP_HEARTBEAT_INTERVAL_MS);
      heartbeatTimer.unref();
    }
    try {
      await work(tally, archive, runId);
    } catch (error) {
      return await record.close(error);
    }
    return await record.close();
  } finally {
    clearInterval(heartbeatTimer);
    await heartbeatUpdate;
    await lock.release();
  }
}

/** Uma execução registrada em coleta_execucao, aberta e ainda não fechada; a trava fica com quem a abriu. */
export interface OpenRunRecord {
  runId: number;
  tally: RunTally;
  archive: RunArchive;
  /**
   * Fecha a execução: envia o arquivo bruto pendente, resolve o status (FALHA quando há `error` ou o envio falha),
   * grava o resumo e devolve o resultado. Chamar uma vez só.
   */
  close(error?: unknown): Promise<RunOutcome>;
}

/**
 * Abre o registro de uma execução sem pegar trava: o ciclo de `withCollectionRun`, usado também pelo lote de
 * contratos municipais, que segura a trava uma vez para várias execuções (uma por município).
 */
export async function openRunRecord(
  context: CollectorContext,
  type: CollectionRunType,
  requestCount: () => number = () => context.pncp.requestCount,
  sweepDeadline?: number,
): Promise<OpenRunRecord> {
  const recording = <T>(operation: () => Promise<T>) => withDbRetry(operation, {
    delaysMs: runRecords.delaysMs,
    onRetry: (error, attempt) => context.logger.warn('Banco caiu ao gravar a execução; nova tentativa', { type, attempt, error: errorMessage(error) }),
  });
  const runId = await recording(() => runRecords.start(context.db, type, sweepDeadline));
  const tally = new RunTally(requestCount());
  tally.details['coverage'] = collectionScope(context.config);
  const archive = new RunArchive({
    storage: context.storage,
    runId,
    day: brasiliaDate(context.now()),
    now: context.now,
    logger: context.logger,
    onFailure: (failure) => tally.addError({ kind: 'archive', ...failure }),
  });
  context.logger.info('Execução iniciada', { runId, type });

  const fail = async (error: unknown): Promise<CollectionRunStatus> => {
    tally.addError({ kind: 'fatal', message: errorMessage(error) });
    markSourceOutage(tally.details, error);
    markDatabaseDrop(tally.details, error);
    context.logger.error('Execução interrompida', { runId, type, error });
    await archive.flush();
    return 'FALHA';
  };
  return {
    runId,
    tally,
    archive,
    async close(error?: unknown): Promise<RunOutcome> {
      let status: CollectionRunStatus;
      if (error !== undefined) {
        status = await fail(error);
      } else {
        try {
          await archive.flush();
          status = tally.resolveStatus();
        } catch (flushError) {
          status = await fail(flushError);
        }
      }
      const archiveSummary = archive.summary();
      if (archiveSummary) {
        tally.details['archive'] = archiveSummary;
      }
      if (context.resourceBudget) {
        tally.details['resources'] = context.resourceBudget.summary();
      }
      const summary = tally.summarize(status, requestCount());
      await recording(() => runRecords.finish(context.db, runId, summary));
      const { details, ...counters } = summary;
      context.logger.info('Execução finalizada', { runId, type, ...counters, omittedErrors: details.omittedErrors });
      return { skipped: false, runId, ...summary };
    },
  };
}

interface CollectionQuery {
  endpoint: PncpEndpoint;
  params: PncpQueryParams;
}

/** Uma consulta por modalidade (e por UF, quando PNCP_STATES restringe a coleta). */
function queriesByModalityAndState(
  config: CollectorConfig,
  endpoint: PncpEndpoint,
  baseParams: PncpQueryParams,
  modalities: readonly number[] = config.pncp.modalities,
): CollectionQuery[] {
  const states: Array<string | null> = config.pncp.states.length > 0 ? config.pncp.states : [null];
  return modalities.flatMap((modality) =>
    states.map((state) => ({
      endpoint,
      params: { ...baseParams, codigoModalidadeContratacao: modality, ...(state ? { uf: state } : {}) },
    })),
  );
}

/** Por que a coleta não grava um registro: sem prazo de proposta ou já encerrado. */
export type NoticeSkipReason = 'withoutDeadline' | 'closed';

const SKIP_DETAIL_KEYS: Record<NoticeSkipReason, string> = {
  withoutDeadline: 'skippedWithoutDeadline',
  closed: 'skippedClosed',
};

/**
 * Registro que a coleta não grava. Sem data de encerramento de proposta, o
 * edital não recebe proposta (ex.: dispensa sem disputa): fica sempre de fora.
 * Já encerrado: só a incremental ignora (a varredura só traz abertos).
 */
export function noticeSkipReason(row: TenderNoticeRow, nowInBrasilia: string, skipClosed: boolean): NoticeSkipReason | null {
  if (!row.proposalClosesAt) {
    return 'withoutDeadline';
  }
  if (skipClosed && row.proposalClosesAt <= nowInBrasilia) {
    return 'closed';
  }
  return null;
}

/**
 * Percorre uma consulta: valida e grava cada página e gera as notificações
 * dela logo em seguida (se a execução cair no meio, o que já entrou foi
 * notificado). No arquivo bruto, só os editais novos ou alterados. Falha do
 * PNCP encerra só esta consulta; falha do banco interrompe a execução.
 */
async function collectQuery(
  context: CollectorContext,
  tally: RunTally,
  archive: RunArchive,
  query: CollectionQuery,
  options: {
    keepHistory?: boolean; notifySince?: string; suppressNotifications?: boolean; deadlineAt?: number; maxPages?: number; concurrency?: number;
    /** Falso quando quem chamou trata a paginação de um dia (nova leitura ou dia corrente provisório). */
    recordPaginationError?: boolean;
  },
): Promise<PncpQueryIssue | null> {
  const nowInBrasilia = brasiliaDateTime(context.now());
  const skipped: Record<NoticeSkipReason, number> = { withoutDeadline: 0, closed: 0 };
  const pages = context.pncp.pages(query.endpoint, query.params, {
    maxPages: options.maxPages,
    verifyComplete: options.keepHistory,
    remainingTime: remainingQueryTime(context.now, options.deadlineAt),
    concurrency: options.concurrency,
  });

  try {
    while (true) {
      if (options.deadlineAt !== undefined && context.now().getTime() >= options.deadlineAt) {
        return 'time';
      }
      const next = await pages.next();
      if (next.done) break;
      const page = next.value;
      tally.recordsRead += page.records.length;
      const rows: TenderNoticeRow[] = [];
      const rawByControlNumber = new Map<string, unknown>();
      for (const record of page.records) {
        const mapped = mapPncpRecord(record);
        if (!mapped.ok) {
          tally.addError({ kind: 'record', controlNumber: mapped.controlNumber, reason: mapped.reason });
          if (options.keepHistory) {
            await archive.append(ARCHIVE_DATASETS.rejectedNotices, [record], { reason: mapped.reason });
          }
          continue;
        }
        if (!isCoveredSphere(collectionScope(context.config), mapped.row.governmentSphere)) {
          tally.addDetailCount('outsideCoverage', 1);
          continue;
        }
        const skipReason = options.keepHistory ? null : noticeSkipReason(mapped.row, nowInBrasilia, false);
        if (skipReason) {
          skipped[skipReason] += 1;
          continue;
        }
        rows.push(mapped.row);
        rawByControlNumber.set(mapped.row.pncpControlNumber, record);
      }

      const result = await upsertNoticePage(context.db, rows);
      await archive.append(
        ARCHIVE_DATASETS.notices,
        options.keepHistory ? [...rawByControlNumber.values()] : result.changedControlNumbers.map((controlNumber) => rawByControlNumber.get(controlNumber)),
      );
      tally.newCount += result.insertedIds.length;
      tally.updatedCount += result.updatedIds.length;
      if (!options.suppressNotifications) {
        tally.notificationCount += await notifyNewNotices(context.db, result.insertedIds, options.notifySince);
        tally.notificationCount += await notifyChangedNotices(context.db, result.updatedIds, options.notifySince);
      }
      context.logger.debug('Página gravada', {
        endpoint: query.endpoint,
        params: query.params,
        page: page.pageNumber,
        remainingPages: page.remainingPages,
        inserted: result.insertedIds.length,
        updated: result.updatedIds.length,
      });
      if (page.remainingPages <= 0 || page.records.length === 0) break;
    }
  } catch (error) {
    if (!(error instanceof PncpRequestError)) {
      throw error;
    }
    const issue = pncpQueryIssue(error);
    if (issue === 'time') return issue;
    if (!options.keepHistory || issue !== 'pagination' ||
      (query.params['dataInicial'] === query.params['dataFinal'] && options.recordPaginationError !== false)) {
      tally.addError({ kind: 'request', params: query.params, ...error.details, message: error.message });
    }
    context.logger.warn('Consulta ao PNCP interrompida', { endpoint: query.endpoint, params: query.params, error });
    return issue;
  } finally {
    await pages.return(undefined);
  }

  for (const reason of Object.keys(skipped) as NoticeSkipReason[]) {
    tally.addDetailCount(SKIP_DETAIL_KEYS[reason], skipped[reason]);
  }
  return null;
}

/** Data final da varredura: hoje (Brasília) + PNCP_HORIZON_DAYS, no formato do PNCP. */
export function sweepFinalDate(now: Date, horizonDays: number): string {
  return toPncpDate(addCalendarDays(brasiliaDate(now), horizonDays));
}

/** Varredura: todas as contratações com proposta em aberto e com prazo, por modalidade (e UF). */
export function runSweep(context: CollectorContext, deadlineAt?: number, onHeartbeat?: (runId: number) => void): Promise<RunOutcome> {
  const stopAt = Math.min(deadlineAt ?? Infinity, context.now().getTime() + SWEEP_TIMEOUT_MS);
  return withCollectionRun(context, 'VARREDURA', COLLECTOR_LOCK_KEYS.collection, async (tally, archive) => {
    const dataFinal = sweepFinalDate(context.now(), context.config.pncp.horizonDays);
    tally.details['dataFinal'] = dataFinal;
    for (const query of queriesByModalityAndState(context.config, 'proposta', { dataFinal })) {
      if (context.now().getTime() >= stopAt || await collectQuery(context, tally, archive, query, { deadlineAt: stopAt }) === 'time') {
        throw new Error('A varredura excedeu o prazo da execução.');
      }
    }
  }, undefined, stopAt, onHeartbeat);
}

export interface NoticeIncrementalOptions {
  deadlineAt?: number;
  historicalWindow?: QueryWindow;
  historyFrom?: string;
}

export function runIncremental(context: CollectorContext, options: NoticeIncrementalOptions = {}): Promise<RunOutcome> {
  return withCollectionRun(context, 'INCREMENTAL', COLLECTOR_LOCK_KEYS.collection, async (tally, archive) => {
    const today = brasiliaDate(context.now());
    const operation = options.historicalWindow || options.historyFrom ? 'history' : 'daily';
    const coverage = collectionScope(context.config);
    const bounded = coverage !== 'national';
    tally.details['operation'] = operation;
    tally.details['source'] = 'pncp';
    const history = await context.db.select({
      queries: sql<unknown>`${tenderCollectionRuns.details}->'queries'`,
      operation: sql<string | null>`${tenderCollectionRuns.details}->>'operation'`,
      startedAt: tenderCollectionRuns.startedAt,
    })
      .from(tenderCollectionRuns)
      .where(and(eq(tenderCollectionRuns.type, 'INCREMENTAL'), ne(tenderCollectionRuns.status, 'EXECUTANDO'),
        sql`${tenderCollectionRuns.details} @> ${JSON.stringify({ source: 'pncp', coverage })}::jsonb`));
    const byKey = new Map<string, Array<RecordedQueryWindow & { daily: boolean }>>();
    const lastAttemptByKey = new Map<string, string>();
    for (const row of history) {
      for (const window of recordedQueryWindows(row)) {
        const windows = byKey.get(window.key) ?? [];
        windows.push({ ...window, daily: row.operation === 'daily' });
        byKey.set(window.key, windows);
        const attempted = window.attempted ?? (window.completed || window.stoppedBy !== undefined);
        if (attempted && row.startedAt > (lastAttemptByKey.get(window.key) ?? '')) {
          lastAttemptByKey.set(window.key, row.startedAt);
        }
      }
    }
    const modalities = bounded ? TENDER_MODALITY_IDS : context.config.pncp.modalities;
    const queries = NOTICE_CHANGE_ENDPOINTS.flatMap((endpoint) => queriesByModalityAndState(context.config, endpoint, {}, modalities));
    const yesterday = addCalendarDays(today, -1);
    const queriesByKey = new Map<string, CollectionQuery>();
    const grouped = queries.map((query): RecordedQueryWindow[] => {
      const key = ['pncp', query.endpoint, query.params['codigoModalidadeContratacao'], query.params['uf'] ?? '*'].join('/');
      queriesByKey.set(key, query);
      const previous = byKey.get(key) ?? [];
      const confirmed = previous.filter(({ completed }) => completed);
      let window: QueryWindow;
      if (options.historicalWindow) {
        window = options.historicalWindow;
      } else if (options.historyFrom) {
        const from = firstMissingDay(options.historyFrom, confirmed);
        if (from > yesterday) return [];
        const end = addCalendarDays(from, DAILY_NOTICE_WINDOW_DAYS - 1);
        window = { from, to: end < yesterday ? end : yesterday };
      } else {
        window = nextDailyQueryWindow(today, previous.filter(({ daily }) => daily), DAILY_NOTICE_WINDOW_DAYS, confirmed);
      }
      // O dia atual e o anterior continuam sujeitos à sobreposição da rotina diária.
      const covered = operation === 'daily'
        ? confirmed.filter(({ from }) => from < yesterday).map((range) => ({ ...range, to: range.to < yesterday ? range.to : addCalendarDays(yesterday, -1) }))
        : confirmed;
      const pending = pendingQueryWindows(window, covered);
      const ranges = bounded ? splitSlowQueryWindows(pending, previous) : pending;
      return ranges.map((range) => ({ key, ...range, completed: false }));
    }).filter((group) => group.length > 0);
    const planned = bounded
      ? interleaveQueryWindows(grouped.sort(([left], [right]) =>
        (lastAttemptByKey.get(left!.key) ?? '').localeCompare(lastAttemptByKey.get(right!.key) ?? '') || left!.from.localeCompare(right!.from)))
      : grouped.flat().sort((left, right) => left.from.localeCompare(right.from));
    tally.details['queries'] = planned;
    const deferredUntil = planned.length > 0 ? await pncpQueriesDeferredUntil(context, 'INCREMENTAL') : undefined;
    if (deferredUntil) {
      tally.details['pncpRetryAfter'] = deferredUntil;
      tally.details['stoppedBy'] = PNCP_UNAVAILABLE;
      tally.incomplete = true;
      return;
    }
    const eligible: RecordedQueryWindow[] = [];
    for (let index = 0; index < planned.length;) {
      if (options.deadlineAt !== undefined && context.now().getTime() >= options.deadlineAt) {
        tally.details['stoppedBy'] = 'time';
        break;
      }
      const detail = planned[index]!;
      const query = queriesByKey.get(detail.key)!;
      const params = { ...query.params, dataInicial: toPncpDate(detail.from), dataFinal: toPncpDate(detail.to) };
      const requestsBefore = context.pncp.requestCount;
      const singleDay = detail.from === detail.to;
      const openDay = isOpenDayWindow(detail, today, operation);
      const queryLimit = singleDay ? NOTICE_SINGLE_DAY_LIMIT_MS : NOTICE_RANGE_LIMIT_MS;
      let deadlineAt = options.deadlineAt;
      // Nova leitura de uma página por vez (sem leitura antecipada): é a mais curta, e a paginação tem menos tempo para mudar.
      const read = (retry: number) => {
        deadlineAt = bounded
          ? Math.min(options.deadlineAt ?? Number.POSITIVE_INFINITY, context.now().getTime() + queryLimit)
          : options.deadlineAt;
        return collectQuery(context, tally, archive, { ...query, params }, {
          keepHistory: true,
          notifySince: addCalendarDays(today, -1),
          suppressNotifications: operation === 'history',
          deadlineAt,
          concurrency: operation === 'daily' && retry === 0 ? context.config.pncp.incrementalConcurrency : undefined,
          // Só a última leitura de um dia conta como erro; o dia corrente provisório não conta.
          recordPaginationError: !openDay && (!singleDay || retry === PAGINATION_RETRIES),
        });
      };
      // O dia corrente não é lido de novo: ele volta na rodada seguinte de qualquer forma.
      const { issue, retries } = singleDay && !openDay ? await readRetryingPagination(read) : { issue: await read(0), retries: 0 };
      if (retries > 0) tally.addDetailCount('paginationRetries', retries);
      detail.attempted = context.pncp.requestCount > requestsBefore;
      if (issue === 'pagination' && openDay) {
        detail.provisional = true;
        detail.stoppedBy = issue;
        tally.addDetailCount('provisionalWindows', 1);
        context.logger.warn('Paginação do dia corrente mudou durante a leitura no PNCP: janela provisória, relida na próxima rodada', {
          key: detail.key, day: detail.from,
        });
        index += 1;
        continue;
      }
      const halves = issue === 'pagination' ? splitQueryWindow(detail) : null;
      if (halves) {
        tally.addDetailCount('paginationSplits', 1);
        const smaller = halves.map((range) => ({ key: detail.key, ...range, completed: false }));
        if (bounded) {
          planned.splice(index, 1);
          planned.push(...smaller);
        } else {
          planned.splice(index, 1, ...smaller);
        }
        continue;
      }
      if (issue === null) {
        eligible.push(detail);
      } else {
        detail.stoppedBy = issue;
        if (issue === PNCP_UNAVAILABLE) deferPncpQueries(tally, context.now());
        if (issue === 'time') tally.addDetailCount('queryTimeLimits', 1);
        if (issue === PNCP_UNAVAILABLE || (issue === 'time' && deadlineAt === options.deadlineAt)) {
          tally.details['stoppedBy'] = issue;
          break;
        }
      }
      index += 1;
    }
    await archive.flush();
    if ((archive.summary()?.failures ?? 0) === 0) {
      for (const detail of eligible) detail.completed = true;
    }
    tally.incomplete = planned.some((window) => !queryWindowSettled(window));
  });
}

export function noticeDailyWindowCompleted(outcome: RunOutcome): boolean {
  if (outcome.skipped || outcome.status === 'FALHA') return false;
  const windows = recordedQueryWindows(outcome.details);
  return (windows.length > 0 || outcome.details['operation'] === 'history') && windows.every(queryWindowSettled);
}

export async function runNoticesBackfill(context: CollectorContext, deadlineAt: number): Promise<RunOutcome> {
  const historyFrom = context.config.pncp.historyFrom;
  if (!historyFrom || context.now().getTime() >= deadlineAt) {
    return { skipped: true, reason: 'Carga histórica de editais sem período configurado ou sem tempo nesta execução' };
  }
  return runIncremental(context, { historyFrom, deadlineAt });
}

/** Coleta manual para depuração: uma modalidade (e UF), com limite de páginas. */
export function runManualCollect(
  context: CollectorContext,
  options: { modality: number; state: string | null; maxPages: number | null },
): Promise<RunOutcome> {
  return withCollectionRun(context, 'MANUAL', COLLECTOR_LOCK_KEYS.collection, async (tally, archive) => {
    const dataFinal = sweepFinalDate(context.now(), context.config.pncp.horizonDays);
    const params: PncpQueryParams = {
      dataFinal,
      codigoModalidadeContratacao: options.modality,
      ...(options.state ? { uf: options.state } : {}),
    };
    tally.details['command'] = 'collect';
    tally.details['params'] = params;
    await collectQuery(context, tally, archive, { endpoint: 'proposta', params }, {
      ...(options.maxPages !== null ? { maxPages: options.maxPages } : {}),
    });
  });
}

/**
 * Lembretes de prazo (PRAZO_3D e PRAZO_1D) dos acompanhamentos "Vou participar" e de vencimento dos documentos do cofre
 * (DOCUMENTO_VENCE_5D, `details.documents`).
 */
export function runDeadlineReminders(context: CollectorContext): Promise<RunOutcome> {
  return withCollectionRun(context, 'LEMBRETES', COLLECTOR_LOCK_KEYS.maintenance, async (tally) => {
    tally.notificationCount += await notifyUpcomingDeadlines(context.db, context.config.coverage);
    const documents = await notifyExpiringDocuments(context.db, brasiliaDate(context.now()));
    tally.notificationCount += documents.created;
    tally.details['documents'] = { ...documents };
  });
}

/** Compatibilidade com agendamentos que ainda chamam o comando antigo. */
export async function runCleanup(): Promise<RunOutcome> {
  return { skipped: true, reason: 'O acervo histórico de editais é preservado' };
}

/** Reavalia NOVO_EDITAL dos editais coletados desde a data; o índice único impede duplicar. */
export function runReprocessNotifications(context: CollectorContext, sinceDate: string): Promise<RunOutcome> {
  return withCollectionRun(context, 'MANUAL', COLLECTOR_LOCK_KEYS.maintenance, async (tally) => {
    tally.details['command'] = 'reprocess-notifications';
    tally.details['since'] = sinceDate;
    tally.notificationCount += await notifyNewNoticesCollectedSince(context.db, sinceDate, context.config.coverage);
  });
}

/** A versão em uso do armazém de contratos para o comando `status`: null sem o R2 ou sem publicação; falha do R2 sai como `error`. */
async function readContractStoreStatus(context: CollectorContext) {
  if (!context.storage) {
    return null;
  }
  try {
    const manifest = await readManifest(context.storage);
    return (
      manifest && {
        revision: manifest.revision,
        publishedAt: manifest.publishedAt,
        today: manifest.today,
        totals: manifest.totals,
        winners: { rows: manifest.datasets.vencedores.reduce((total, file) => total + file.rows, 0) },
      }
    );
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

export async function readStatus(context: CollectorContext) {
  const fromYear = Number(context.config.federal.from.slice(0, 4));
  return {
    ...(await readCollectionStatus(context.db)),
    contractStore: await readContractStoreStatus(context),
    federal: await readFederalProgress(context.db, fromYear),
  };
}
