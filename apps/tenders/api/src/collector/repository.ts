import type { Pool } from 'pg';
import { and, count, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import {
  tenderCollectionRuns,
  tenderNotices,
  type CollectionRunDetails,
} from '../db/schema';
import type { CollectionRunStatus, CollectionRunType } from '../domains';
import { readBackfillProgress } from './contractProgress';
import { readResultBackfillProgress } from './resultProgress';
import type { TendersDb } from './database';
import type { TenderNoticeRow } from './mapping';

/**
 * Chaves do pg_try_advisory_lock: uma para as coletas de editais, outra para
 * lembretes, limpeza e reprocessamento, a dos contratos (coleta diária, carga
 * e avisos) e dos vencedores (coleta diária e carga), que não bloqueia a
 * varredura de editais nem é bloqueada por ela, e a da exportação do JSON dos
 * editais, que só impede duas exportações juntas. Contratos e vencedores
 * dividem a trava porque publicam no mesmo manifesto do armazém e usam a mesma
 * pasta de trabalho: os dois gravadores nunca rodam juntos.
 *
 * Todas as travas do banco de Licitações ficam aqui, inclusive as de transação (pg_advisory_xact_lock): as duas formas
 * dividem o mesmo espaço de chaves no Postgres, e um número repetido faz processos sem relação esperarem um pelo outro.
 */
export const COLLECTOR_LOCK_KEYS = {
  collection: 7_274_001,
  maintenance: 7_274_002,
  contracts: 7_274_003,
  noticesExport: 7_274_004,
  orchestration: 7_274_005,
  diaryArchives: 7_274_006,
  /** Entrega das notificações por e-mail e resumo (services/notificationDelivery.ts), trava de transação. */
  notificationDelivery: 7_274_007,
  /** Vaga da rotina diária agendada (dailySchedule.ts), trava de transação. */
  dailySchedule: 7_274_008,
  /**
   * Avisos de contrato novo de concorrente (contractNotifications.ts), trava de transação: uma correção da data de
   * publicação não cria outro aviso. Usava 7_274_006, a mesma chave do acervo de diários (auditoria /limpar, 24/12/2026).
   */
  competitorNotices: 7_274_009,
  /** Orquestração da parte de contratos da rotina diária (PNCP_CONTRATOS), separada da de editais. */
  contractsOrchestration: 7_274_010,
} as const;

export interface CollectorLock {
  release(): Promise<void>;
}
/**
 * Lock de sessão do Postgres numa conexão dedicada durante toda a execução.
 * SQL direto no client do pg: o lock pertence à conexão, e o Drizzle sobre o
 * pool não garante a mesma conexão entre consultas.
 */
export async function tryAcquireCollectorLock(pool: Pool, key: number): Promise<CollectorLock | null> {
  const client = await pool.connect();
  let acquired = false;
  try {
    const result = await client.query<{ acquired: boolean }>('SELECT pg_try_advisory_lock($1) AS acquired', [key]);
    acquired = result.rows[0]?.acquired === true;
  } finally {
    if (!acquired) {
      client.release();
    }
  }
  if (!acquired) {
    return null;
  }

  return {
    async release() {
      try {
        await client.query('SELECT pg_advisory_unlock($1)', [key]);
      } finally {
        client.release();
      }
    },
  };
}

// Colunas regravadas quando o edital muda; o número de controle é a chave, e
// as datas de coleta têm regra própria.
const NOT_REFRESHED_FIELDS = new Set(['id', 'pncpControlNumber', 'firstCollectedAt', 'lastCollectedAt', 'searchVector']);
const REFRESH_FROM_EXCLUDED = Object.fromEntries(
  Object.entries(getTableColumns(tenderNotices))
    .filter(([field]) => !NOT_REFRESHED_FIELDS.has(field))
    .map(([field, column]) => [field, sql.raw(`excluded."${column.name}"`)]),
);

export interface NoticePageResult {
  insertedIds: number[];
  updatedIds: number[];
  /** Números de controle dos inseridos e dos atualizados: o que vai para o arquivo bruto. */
  changedControlNumbers: string[];
  unchangedCount: number;
}

/** O mesmo edital duas vezes na página quebraria o ON CONFLICT DO UPDATE: fica o último. */
function keepLastByControlNumber(rows: TenderNoticeRow[]): TenderNoticeRow[] {
  return [...new Map(rows.map((row) => [row.pncpControlNumber, row])).values()];
}

/**
 * Grava uma página numa transação. Novo entra; existente com hash ou data de
 * atualização diferente é regravado; igual só tem a última coleta atualizada.
 * `xmax = 0` no RETURNING separa as linhas inseridas das atualizadas.
 */
export async function upsertNoticePage(db: TendersDb, rows: TenderNoticeRow[]): Promise<NoticePageResult> {
  const uniqueRows = keepLastByControlNumber(rows);
  if (uniqueRows.length === 0) {
    return { insertedIds: [], updatedIds: [], changedControlNumbers: [], unchangedCount: 0 };
  }

  return db.transaction(async (tx) => {
    const changed = await tx
      .insert(tenderNotices)
      .values(uniqueRows)
      .onConflictDoUpdate({
        target: tenderNotices.pncpControlNumber,
        set: { ...REFRESH_FROM_EXCLUDED, lastCollectedAt: sql`now()` },
        setWhere: sql`(${tenderNotices.pncpUpdatedAt} IS NULL OR excluded."data_atualizacao_pncp" >= ${tenderNotices.pncpUpdatedAt})
          AND (${tenderNotices.payloadHash} IS DISTINCT FROM excluded."hash_payload"
            OR ${tenderNotices.pncpUpdatedAt} IS DISTINCT FROM excluded."data_atualizacao_pncp")`,
      })
      .returning({
        id: tenderNotices.id,
        controlNumber: tenderNotices.pncpControlNumber,
        inserted: sql<boolean>`(xmax = 0)`,
      });

    const changedNumbers = new Set(changed.flatMap((row) => row.controlNumber === null ? [] : [row.controlNumber]));
    const unchangedNumbers = uniqueRows
      .map((row) => row.pncpControlNumber)
      .filter((controlNumber) => !changedNumbers.has(controlNumber));
    if (unchangedNumbers.length > 0) {
      await tx
        .update(tenderNotices)
        .set({ lastCollectedAt: sql`now()` })
        .where(inArray(tenderNotices.pncpControlNumber, unchangedNumbers));
    }

    return {
      insertedIds: changed.filter((row) => row.inserted).map((row) => row.id),
      updatedIds: changed.filter((row) => !row.inserted).map((row) => row.id),
      changedControlNumbers: [...changedNumbers],
      unchangedCount: unchangedNumbers.length,
    };
  });
}

export interface CollectionRunSummary {
  status: CollectionRunStatus;
  requestCount: number;
  recordsRead: number;
  newCount: number;
  updatedCount: number;
  notificationCount: number;
  errorCount: number;
  details: CollectionRunDetails;
}

export async function startCollectionRun(db: TendersDb, type: CollectionRunType, sweepDeadline?: number): Promise<number> {
  const [run] = await db
    .insert(tenderCollectionRuns)
    .values({
      type,
      status: 'EXECUTANDO',
      details: sweepDeadline === undefined ? {} : sql`jsonb_build_object(
        'heartbeatAt', now(), 'deadlineAt', ${new Date(sweepDeadline).toISOString()}::text
      )`,
    })
    .returning({ id: tenderCollectionRuns.id });
  if (!run) {
    throw new Error('Não foi possível registrar o início da execução');
  }
  return run.id;
}

export async function finishCollectionRun(db: TendersDb, runId: number, summary: CollectionRunSummary): Promise<void> {
  await db
    .update(tenderCollectionRuns)
    .set({ ...summary, finishedAt: sql`now()` })
    .where(runningCollection(runId));
}

function runningCollection(runId: number) {
  return and(eq(tenderCollectionRuns.id, runId), eq(tenderCollectionRuns.status, 'EXECUTANDO'));
}

export const SWEEP_TIMEOUT_MS = 60 * 60_000;
export const SWEEP_HEARTBEAT_INTERVAL_MS = 30_000;
export const SWEEP_HEARTBEAT_EXPIRY_MS = 5 * 60_000;

export async function failSupervisedSweep(db: TendersDb, runId: number, reason: string): Promise<void> {
  await db.update(tenderCollectionRuns)
    .set({
      status: 'FALHA',
      finishedAt: sql`now()`,
      errorCount: sql`${tenderCollectionRuns.errorCount} + 1`,
      details: sql`${tenderCollectionRuns.details} || jsonb_build_object(
        'errors', jsonb_build_array(jsonb_build_object('kind', 'watchdog', 'message', ${reason}::text))
      )`,
    })
    .where(and(runningCollection(runId), eq(tenderCollectionRuns.type, 'VARREDURA')));
}

export async function refreshSweepHeartbeat(db: TendersDb, runId: number): Promise<boolean> {
  const updated = await db.update(tenderCollectionRuns)
    .set({ details: sql`jsonb_set(${tenderCollectionRuns.details}, '{heartbeatAt}', to_jsonb(now()))` })
    .where(runningCollection(runId))
    .returning({ id: tenderCollectionRuns.id });
  return updated.length > 0;
}

/** A trava compartilhada protege execuções legadas que ainda não registram heartbeat. */
export async function failExpiredSweeps(db: TendersDb, pool: Pool): Promise<number[]> {
  const details = tenderCollectionRuns.details;
  const legacyLock = await tryAcquireCollectorLock(pool, COLLECTOR_LOCK_KEYS.collection);
  try {
    const expired = await db.update(tenderCollectionRuns)
      .set({
        status: 'FALHA',
        finishedAt: sql`now()`,
        errorCount: sql`${tenderCollectionRuns.errorCount} + 1`,
        details: sql`${details} || jsonb_build_object(
          'errors', jsonb_build_array(jsonb_build_object(
            'kind', 'watchdog', 'message', 'Varredura interrompida por falta de sinal ou por exceder o prazo.'
          ))
        )`,
      })
      .where(and(
        eq(tenderCollectionRuns.type, 'VARREDURA'),
        eq(tenderCollectionRuns.status, 'EXECUTANDO'),
        sql`(
          (${details} ->> 'deadlineAt')::timestamptz + interval '1 minute' < now()
          OR (${details} ->> 'heartbeatAt')::timestamptz < now() - ${SWEEP_HEARTBEAT_EXPIRY_MS} * interval '1 millisecond'
          OR (${Boolean(legacyLock)} AND NOT (${details} ? 'heartbeatAt')
            AND ${tenderCollectionRuns.startedAt} < now() - ${SWEEP_TIMEOUT_MS} * interval '1 millisecond')
        )`,
      ))
      .returning({ id: tenderCollectionRuns.id });
    return expired.map(({ id }) => id);
  } finally {
    await legacyLock?.release();
  }
}

/** Última execução de cada tipo, os totais de editais e de contratos e o andamento da carga, para o comando `status`. */
export async function readCollectionStatus(db: TendersDb) {
  const latestRuns = await db
    .selectDistinctOn([tenderCollectionRuns.type])
    .from(tenderCollectionRuns)
    .where(sql`coalesce(${tenderCollectionRuns.details}->>'operation', '') NOT IN ('repair', 'history')`)
    .orderBy(tenderCollectionRuns.type, desc(tenderCollectionRuns.startedAt));

  const [totals] = await db
    .select({
      notices: count(),
      openNotices: sql<number>`count(*) FILTER (WHERE ${tenderNotices.situationId} = 1 AND ${tenderNotices.proposalClosesAt} > now())`.mapWith(Number),
    })
    .from(tenderNotices);

  return {
    latestRuns,
    totals: totals ?? { notices: 0, openNotices: 0 },
    contracts: { backfill: await readBackfillProgress(db) },
    winners: { backfill: await readResultBackfillProgress(db) },
  };
}
