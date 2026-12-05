import { and, count, desc, eq, gte, lte, max, min, ne, sql } from 'drizzle-orm';
import type { TenderCoverage, TenderReadScope } from '../config/coverage';
import { tenderCollectionRuns, tenderContractBackfillDays, type CollectionRunDetails } from '../db/schema';
import type { TendersDb } from './database';
import { addCalendarDays } from './dates';
import { PNCP_CONTRACT_ENDPOINTS, type PncpContractEndpoint } from './pncpClient';
import { firstMissingDay, pendingQueryWindows, recordedQueryWindows, type QueryWindow, type RecordedQueryWindow } from './queryWindows';

// O andamento da coleta de contratos, que fica no Postgres (plano
// .plans/licitacoes-contratos-no-r2.md): o último dia que cada consulta da
// coleta diária leu sem falha do PNCP (nos detalhes de coleta_execucao) e os dias
// da carga inicial já concluídos (licitacoes.contrato_carga_dia). Os contratos
// em si estão no armazém do R2 (contractStore).

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** O fim (AAAA-MM-DD) da consulta completa nos detalhes de uma coleta diária; fora do formato, nada. */
function completedDayOf(details: CollectionRunDetails | undefined, endpoint: string): string | null {
  const queries = details?.['queries'];
  if (!Array.isArray(queries)) {
    return null;
  }
  for (const query of queries) {
    if (typeof query !== 'object' || query === null) {
      continue;
    }
    const entry = query as Record<string, unknown>;
    const to = entry['to'];
    if (entry['endpoint'] === endpoint && entry['completed'] === true && typeof to === 'string' && ISO_DAY.test(to)) {
      return to;
    }
  }
  return null;
}

/** Tipos de execução diária que guardam em `detalhes.queries` até onde cada consulta leu. */
export type DailyRunType = 'CONTRATOS_DIARIA' | 'VENCEDORES_DIARIA';

/**
 * Último dia lido sem falha numa consulta da coleta diária: o fim da execução
 * mais recente do tipo em que a consulta aparece em `detalhes.queries` com
 * `completed: true`. Execuções sem esse registro (anteriores à regra, ou
 * interrompidas antes de gravar) não contam. Uma execução que não conseguiu
 * publicar o armazém grava as consultas como não concluídas (contractRuns.ts e
 * resultRuns.ts).
 */
export async function readLastCompletedDay(
  db: TendersDb,
  type: DailyRunType,
  endpoint: string,
  coverage: TenderCoverage = 'national',
): Promise<string | null> {
  const completedQuery = JSON.stringify({ queries: [{ endpoint, completed: true }] });
  const [run] = await db
    .select({ details: tenderCollectionRuns.details })
    .from(tenderCollectionRuns)
    .where(
      and(
        eq(tenderCollectionRuns.type, type),
        ne(tenderCollectionRuns.status, 'EXECUTANDO'),
        type === 'CONTRATOS_DIARIA' ? sql`${tenderCollectionRuns.details}->>'operation' IS DISTINCT FROM 'repair'` : undefined,
        type === 'CONTRATOS_DIARIA' && coverage === 'national'
          ? sql`${tenderCollectionRuns.details}->>'coverage' IS DISTINCT FROM 'municipal'`
          : undefined,
        // Contenção do JSONB (@>): o Drizzle não tem esse operador, e o valor vai como parâmetro.
        sql`${tenderCollectionRuns.details} @> ${completedQuery}::jsonb`,
      ),
    )
    .orderBy(desc(tenderCollectionRuns.startedAt), desc(tenderCollectionRuns.id))
    .limit(1);
  return completedDayOf(run?.details, endpoint);
}

export type ContractQueryWindow = RecordedQueryWindow & { repair: boolean };

export function recordedContractQueryWindows(details: CollectionRunDetails): ContractQueryWindow[] {
  const queries = details['queries'];
  if (!Array.isArray(queries)) return [];
  return recordedQueryWindows({ queries: queries.map((query: unknown) =>
    typeof query === 'object' && query !== null && 'endpoint' in query ? { ...query, key: query.endpoint } : query) })
    .map((window) => ({ ...window, repair: details['operation'] === 'repair' }));
}

export async function readContractQueryWindows(db: TendersDb, coverage: TenderReadScope): Promise<ContractQueryWindow[]> {
  const rows = await db.select({
    queries: sql<unknown>`${tenderCollectionRuns.details}->'queries'`,
    operation: sql<string | null>`${tenderCollectionRuns.details}->>'operation'`,
  }).from(tenderCollectionRuns)
    .where(and(eq(tenderCollectionRuns.type, 'CONTRATOS_DIARIA'), ne(tenderCollectionRuns.status, 'EXECUTANDO'),
      // Rodadas isoladas de uma esfera jamais avançam os marcos municipal ou nacional.
      coverage === 'municipal'
        ? sql`coalesce(${tenderCollectionRuns.details}->>'coverage', 'national') IN ('municipal', 'national')`
        : sql`coalesce(${tenderCollectionRuns.details}->>'coverage', 'national') = ${coverage}`));
  return rows.flatMap(recordedContractQueryWindows);
}

/** Avança a referência diária somente pelos reparos contíguos à cobertura diária. */
export function contractDailyBoundary(windows: readonly ContractQueryWindow[], today: string): string | null {
  const confirmed = windows.filter(({ completed, from }) => completed && from <= today);
  const dailyEnd = newestDay(confirmed.filter(({ repair }) => !repair));
  if (dailyEnd === null) return null;
  const end = addCalendarDays(firstMissingDay(dailyEnd, confirmed), -1);
  return end < today ? end : today;
}

function newestDay(windows: readonly QueryWindow[]): string | null {
  return windows.reduce<string | null>((end, range) => end === null || range.to > end ? range.to : end, null);
}

export function pendingContractWindows(
  endpoint: PncpContractEndpoint,
  range: QueryWindow,
  windows: readonly ContractQueryWindow[],
  publishedBackfillDays: ReadonlySet<string>,
): QueryWindow[] {
  const confirmed: QueryWindow[] = windows.filter(({ key, completed }) => key === endpoint && completed);
  if (endpoint === 'contratos') confirmed.push(...[...publishedBackfillDays].map((day) => ({ from: day, to: day })));
  return pendingQueryWindows(range, confirmed);
}

/** Recent gaps between the initial load and confirmed daily windows, including manual repairs. */
export async function readRecentContractGap(
  db: TendersDb,
  today: string,
  coverage: TenderCoverage,
  maxWindowDays: number,
): Promise<QueryWindow | null> {
  const lastBackfillDay = await readNewestBackfillDay(db);
  const windows = await readContractQueryWindows(db, coverage);
  const gaps = PNCP_CONTRACT_ENDPOINTS.flatMap((endpoint) => {
    const endpointWindows = windows.filter(({ key }) => key === endpoint);
    const startOfDaily = endpointWindows.filter(({ repair }) => !repair).map(({ from }) => from).sort()[0];
    const from = lastBackfillDay ? addCalendarDays(lastBackfillDay, 1) : startOfDaily;
    const confirmed = endpointWindows.filter(({ completed }) => completed);
    const newest = newestDay(confirmed);
    if (!from || !newest || from >= today || from > newest) return [];
    const to = newest < today ? newest : addCalendarDays(today, -1);
    return pendingQueryWindows({ from, to }, confirmed).slice(0, 1);
  }).sort((a, b) => a.from.localeCompare(b.from));
  const gap = gaps[0];
  if (!gap) return null;
  const cap = addCalendarDays(gap.from, maxWindowDays - 1);
  return { from: gap.from, to: cap < gap.to ? cap : gap.to };
}

/** Dias da carga já concluídos entre `from` e `to` (AAAA-MM-DD, inclusive). */
export async function readCompletedBackfillDays(db: TendersDb, from: string, to: string): Promise<Set<string>> {
  const rows = await db
    .select({ day: tenderContractBackfillDays.day })
    .from(tenderContractBackfillDays)
    .where(and(gte(tenderContractBackfillDays.day, from), lte(tenderContractBackfillDays.day, to)));
  return new Set(rows.map((row) => row.day));
}

/** Dia mais recente que a carga já concluiu: depois da primeira execução, é o fim fixo da faixa. */
export async function readNewestBackfillDay(db: TendersDb): Promise<string | null> {
  const [row] = await db.select({ day: max(tenderContractBackfillDays.day) }).from(tenderContractBackfillDays);
  return row?.day ?? null;
}

export interface BackfillDayCounts {
  recordsRead: number;
  storedCount: number;
  termsChecked: number;
}

/** Marca o dia da carga como concluído (só depois de o armazém publicar o dia). */
export async function markBackfillDayCompleted(db: TendersDb, day: string, counts: BackfillDayCounts): Promise<void> {
  await db
    .insert(tenderContractBackfillDays)
    .values({ day, ...counts })
    .onConflictDoUpdate({
      target: tenderContractBackfillDays.day,
      set: { ...counts, completedAt: sql`now()` },
    });
}

export interface BackfillProgress {
  completedDays: number;
  oldestDay: string | null;
  newestDay: string | null;
}

/** Andamento da carga, para o comando `status` e Configurações › Coleta. */
export async function readBackfillProgress(db: TendersDb): Promise<BackfillProgress> {
  const [backfill] = await db
    .select({
      completedDays: count(),
      oldestDay: min(tenderContractBackfillDays.day),
      newestDay: max(tenderContractBackfillDays.day),
    })
    .from(tenderContractBackfillDays);
  return {
    completedDays: backfill?.completedDays ?? 0,
    oldestDay: backfill?.oldestDay ?? null,
    newestDay: backfill?.newestDay ?? null,
  };
}
