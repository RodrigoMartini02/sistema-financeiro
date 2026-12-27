import { and, eq, gte, max, min, sql } from 'drizzle-orm';
import { tenderCollectionJobs, tenderCollectionSourceStates } from '../db/schema';
import type { TendersDb } from './database';
import type { CollectionJobKind, CollectionSourcePauseOrigin } from '../domains';
import {
  isUndefinedTableError,
  readCollectionSourceStates,
  recordCanaryEnded,
  recordCanaryReleased,
  recordCollectionSourcePause,
  recordCollectionSourceResumed,
  type CollectionSourceState,
} from './collectionSourceState';
import { PNCP_COVERAGE_SOURCE } from './coverageMap';
import { brasiliaDate, brasiliaDateTime } from './dates';
import {
  AUTO_REQUEUES_DETAIL,
  autoRequeueCollectionJobs,
  collectionJobExists,
  collectionJobKey,
  collectionJobProgress,
  countAutoRequeuesSince,
  countDueCollectionJobs,
  FAILURE_CAUSE_DETAIL,
  JobFailureCause,
  LEGACY_TRANSIENT_FAILURE_TEXTS,
  municipalRoundWindow,
  openCollectionJobs,
  pauseCollectionJob,
  pausedCollectionSources,
  releaseCanaryCollectionJob,
  releaseStalledCollectionJobs,
  setCollectionSourcePaused,
  sourceFailedCollectionJobsSince,
  transientFailedCollectionJobs,
  type CollectionJob,
  type FailedCollectionJob,
} from './jobQueue';

// Supervisor da fila: roda a cada poucos minutos, separado do executor. Devolve
// à fila o que travou (sem batimento), pausa a fonte que só falha (portal fora
// do ar ou bloqueando) e aponta o PNCP atrasado (editais e contratos, cada um no seu tipo de tarefa). A fonte que ele
// pausou é testada com uma tarefa real (canário) e volta sozinha quando o teste conclui; as tarefas que falharam no
// surto ou por causa passageira voltam à fila com limites (plano .plans/supervisor-com-autocorrecao.md). O que ele encontra vai para o
// aviso do painel de administração (/collection/alert) e para a notificação do
// Windows (scripts/supervise-collection-queue.ps1).

export const QUEUE_SUPERVISION = {
  /** Sem batimento por mais que isso, a tarefa é considerada travada. */
  stalledAfterMs: 30 * 60_000,
  /** Janela das falhas repetidas. */
  failureWindowMs: 24 * 60 * 60_000,
  /** Falhas definitivas na janela, sem nenhuma conclusão, que pausam a fonte. */
  failuresToPause: 5,
  /** Sem tarefa do PNCP (editais ou contratos) concluída nesse tempo, aquela parte está atrasada. */
  pncpLateAfterMs: 36 * 60 * 60_000,
  /** Primeiro teste da fonte pausada; dobra a cada teste que falha, até canaryMaxDelayMs. */
  canaryFirstDelayMs: 60 * 60_000,
  canaryMaxDelayMs: 24 * 60 * 60_000,
  /** Na retomada, voltam as tarefas da fonte que falharam desde esse tempo antes da pausa. */
  burstWindowMs: 24 * 60 * 60_000,
  /** Devoluções automáticas por tarefa e, somando todas as fontes, por 24 horas. */
  autoRequeuesPerJob: 1,
  autoRequeuesPerDay: 500,
} as const;

export type SupervisionSettings = { -readonly [Key in keyof typeof QUEUE_SUPERVISION]: number };

export type QueueProblem =
  | { type: 'stalled'; jobs: number; sources: string[] }
  | { type: 'source-paused'; source: string; failures: number; lastError: string | null; nextCanaryAt?: string | null }
  | { type: 'source-failing'; source: string; failures: number; lastError: string | null }
  | {
    type: 'source-held'; source: string; origin: CollectionSourcePauseOrigin; pausedAt: string | null;
    nextCanaryAt: string | null; canaryRunning: boolean; canaryFailures: number;
  }
  | { type: 'source-resumed'; source: string; jobs: number; requeued: number }
  | { type: 'source-canary-failed'; source: string; failures: number; nextCanaryAt: string }
  | { type: 'jobs-requeued'; jobs: number; sources: string[] }
  | { type: 'source-state-missing' }
  | { type: 'pncp-late'; kind: PncpJobKind; lastCompletedAt: string | null; firstQueuedAt: string | null };

/** As duas partes da rotina do PNCP; cada uma tem seu próprio prazo de atraso. */
export const PNCP_JOB_KINDS = ['PNCP_DIARIA', 'PNCP_CONTRATOS'] as const satisfies readonly CollectionJobKind[];
export type PncpJobKind = (typeof PNCP_JOB_KINDS)[number];

export interface SourceHealth {
  source: string;
  failed: number;
  completed: number;
  lastError: string | null;
}

/** Fontes que só falharam na janela: pausar (a fila para de insistir) ou só avisar. */
export function failingSources(health: readonly SourceHealth[], failuresToPause: number): SourceHealth[] {
  return health.filter((row) => row.failed >= failuresToPause && row.completed === 0);
}

/**
 * O prazo conta da última conclusão do PNCP; antes da primeira, da primeira tarefa do PNCP na fila
 * (a fila recém-ativada ainda não teve tempo de concluir). Sem nenhuma das duas, não há atraso.
 */
export function pncpIsLate(lastCompletedAt: string | null, firstQueuedAt: string | null, now: Date, lateAfterMs: number): boolean {
  const reference = lastCompletedAt ?? firstQueuedAt;
  return reference !== null && now.getTime() - new Date(reference).getTime() > lateAfterMs;
}

const healthColumns = {
  source: tenderCollectionJobs.source,
  failed: sql<number>`count(*) FILTER (WHERE ${tenderCollectionJobs.state} = 'FALHOU')::int`,
  completed: sql<number>`count(*) FILTER (WHERE ${tenderCollectionJobs.state} = 'CONCLUIDA')::int`,
  lastError: sql<string | null>`(array_agg(${tenderCollectionJobs.error} ORDER BY ${tenderCollectionJobs.updatedAt} DESC)
    FILTER (WHERE ${tenderCollectionJobs.state} = 'FALHOU'))[1]`,
};

/** Falhas e conclusões por fonte desde `since` (sem a tabela de estado: a regra antiga, sem contar a retomada). */
async function sourceHealth(db: TendersDb, since: string): Promise<SourceHealth[]> {
  return db
    .select(healthColumns)
    .from(tenderCollectionJobs)
    .where(gte(tenderCollectionJobs.updatedAt, since))
    .groupBy(tenderCollectionJobs.source);
}

/** Falhas e conclusões por fonte desde `since` ou desde a última retomada dela, o que for mais recente. */
async function sourceHealthSinceResume(db: TendersDb, since: string): Promise<SourceHealth[]> {
  return db
    .select(healthColumns)
    .from(tenderCollectionJobs)
    .leftJoin(tenderCollectionSourceStates, eq(tenderCollectionSourceStates.source, tenderCollectionJobs.source))
    .where(and(
      gte(tenderCollectionJobs.updatedAt, since),
      sql`(${tenderCollectionSourceStates.resumedAt} IS NULL OR ${tenderCollectionJobs.updatedAt} >= ${tenderCollectionSourceStates.resumedAt})`,
    ))
    .groupBy(tenderCollectionJobs.source);
}

/** Espera até o próximo teste da fonte pausada: o primeiro em 1 h, dobrando a cada teste que falha, até 24 h. */
export function canaryDelayMs(failures: number, settings: Pick<SupervisionSettings, 'canaryFirstDelayMs' | 'canaryMaxDelayMs'>): number {
  return Math.min(settings.canaryFirstDelayMs * 2 ** Math.max(0, failures), settings.canaryMaxDelayMs);
}

/**
 * Pausa sem estado (anterior à migration 0042, como a do TCE-PE em 27/12/2026): é do supervisor se a fonte ainda cumpre
 * a regra de falhas; senão, foi pausada à mão e só volta com `queue resume`.
 */
export function legacyPauseOrigin(stillFailing: boolean): CollectionSourcePauseOrigin {
  return stillFailing ? 'supervisor' : 'manual';
}

/** O que o canário diz da fonte. */
export enum CanaryProgress {
  /** Concluiu: a fonte voltou. */
  Completed = 'completed',
  /** Gastou uma tentativa (falhou ou espera a próxima): a fonte continua fora. */
  Failed = 'failed',
  /** Ainda não rodou, está rodando ou foi adiado sem gastar tentativa (trava ocupada). */
  Waiting = 'waiting',
  /** A tarefa sumiu ou foi pausada de novo: o teste recomeça. */
  Missing = 'missing',
}

export function canaryProgress(job: Pick<CollectionJob, 'state' | 'attempts'> | null, attemptsAtRelease: number): CanaryProgress {
  if (!job) return CanaryProgress.Missing;
  switch (job.state) {
    case 'CONCLUIDA':
      return CanaryProgress.Completed;
    case 'FALHOU':
      return CanaryProgress.Failed;
    case 'EXECUTANDO':
      return CanaryProgress.Waiting;
    case 'PAUSADA':
      return CanaryProgress.Missing;
    case 'PENDENTE':
    case 'AGUARDANDO':
      return job.attempts > attemptsAtRelease ? CanaryProgress.Failed : CanaryProgress.Waiting;
  }
}

/** Hora do próximo teste da fonte pausada pelo supervisor (sem canário rodando). */
export function isCanaryDue(state: Pick<CollectionSourceState, 'pauseOrigin' | 'canaryJobId' | 'nextCanaryAt'>, now: Date): boolean {
  return state.pauseOrigin === 'supervisor' && state.canaryJobId === null && state.nextCanaryAt !== null
    && new Date(state.nextCanaryAt).getTime() <= now.getTime();
}

/** Quantas devoluções automáticas a tarefa já teve (detalhes.autoRequeues). */
export function autoRequeueCount(details: Readonly<Record<string, unknown>>): number {
  const value = details[AUTO_REQUEUES_DETAIL];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** A falha é passageira: causa estruturada (queda nativa, lote sem resultado) ou um dos textos de antes dela. */
export function isTransientFailure(job: Pick<FailedCollectionJob, 'error' | 'details'>): boolean {
  const cause = job.details[FAILURE_CAUSE_DETAIL];
  if (Object.values(JobFailureCause).some((known) => known === cause)) return true;
  const error = job.error ?? '';
  return LEGACY_TRANSIENT_FAILURE_TEXTS.some((text) => error.includes(text));
}

/**
 * O que volta à fila nesta passada, na ordem dada e até o saldo do dia: sem ultrapassar as devoluções por tarefa, só as
 * passageiras quando pedido, e sem a tarefa municipal cuja janela já tem outra tarefa aberta (ela já vai ler o mesmo).
 */
export function requeueSelection(
  candidates: readonly FailedCollectionJob[],
  openWindows: ReadonlySet<string>,
  budget: number,
  options: { maxAutoRequeues: number; transientOnly: boolean },
): FailedCollectionJob[] {
  const selected: FailedCollectionJob[] = [];
  for (const job of candidates) {
    if (selected.length >= budget) break;
    if (autoRequeueCount(job.details) >= options.maxAutoRequeues) continue;
    if (options.transientOnly && !isTransientFailure(job)) continue;
    const window = job.kind === 'FONTE_MUNICIPAL' ? municipalRoundWindow(job.source, job.slice) : null;
    if (window && openWindows.has(window)) continue;
    selected.push(job);
  }
  return selected;
}

/** Janelas municipais com tarefa aberta (pendente, aguardando ou rodando). */
async function openMunicipalWindows(db: TendersDb): Promise<Set<string>> {
  const windows = (await openCollectionJobs(db, 'FONTE_MUNICIPAL')).map((job) => municipalRoundWindow(job.source, job.slice));
  return new Set(windows.filter((window): window is string => window !== null));
}

/** Teto das candidatas lidas por passada (a seleção corta no saldo do dia). */
const REQUEUE_CANDIDATES_LIMIT = 2_000;

function heldState(source: string, pause: { origin: CollectionSourcePauseOrigin; pausedAt: string; nextCanaryAt: string | null },
  previous: CollectionSourceState | undefined, now: Date): CollectionSourceState {
  return {
    source,
    pauseOrigin: pause.origin,
    pausedAt: pause.pausedAt,
    resumedAt: previous?.resumedAt ?? null,
    canaryJobId: null,
    canaryAttempts: null,
    canaryFailures: 0,
    nextCanaryAt: pause.nextCanaryAt,
    updatedAt: now.toISOString(),
  };
}

/**
 * Pausa, teste e retomada das fontes e devolução automática à fila. Com `repair: false` (painel) só lê e descreve as
 * fontes pausadas; as escritas são só as das regras do plano .plans/supervisor-com-autocorrecao.md.
 */
async function superviseSources(
  db: TendersDb,
  options: SupervisionOptions,
  settings: SupervisionSettings,
  states: Map<string, CollectionSourceState>,
  problems: QueueProblem[],
): Promise<void> {
  const { now, repair } = options;
  const at = now.toISOString();
  const since = new Date(now.getTime() - settings.failureWindowMs).toISOString();
  const failing = new Map(failingSources(await sourceHealthSinceResume(db, since), settings.failuresToPause)
    .map((row) => [row.source, row]));

  // Pausa sem estado: adotada como do supervisor (teste já nesta passada) ou como manual.
  for (const paused of await pausedCollectionSources(db)) {
    if (states.get(paused.source)?.pauseOrigin) continue;
    const origin = legacyPauseOrigin(failing.has(paused.source));
    const pause = { origin, pausedAt: paused.lastPausedAt ?? at, nextCanaryAt: origin === 'supervisor' ? at : null };
    if (repair) await recordCollectionSourcePause(db, paused.source, pause, now);
    states.set(paused.source, heldState(paused.source, pause, states.get(paused.source), now));
  }

  // Fonte que só falha desde a última retomada: pausa, com o primeiro teste marcado.
  for (const row of failing.values()) {
    if (states.get(row.source)?.pauseOrigin) continue;
    const nextCanaryAt = new Date(now.getTime() + canaryDelayMs(0, settings)).toISOString();
    if (!repair || await setCollectionSourcePaused(db, row.source, true, now) === 0) {
      problems.push({ type: 'source-failing', source: row.source, failures: row.failed, lastError: row.lastError });
      continue;
    }
    const pause = { origin: 'supervisor' as const, pausedAt: at, nextCanaryAt };
    await recordCollectionSourcePause(db, row.source, pause, now);
    states.set(row.source, heldState(row.source, pause, states.get(row.source), now));
    problems.push({ type: 'source-paused', source: row.source, failures: row.failed, lastError: row.lastError, nextCanaryAt });
  }

  let budget: number | null = null;
  const remainingBudget = async () => {
    budget ??= Math.max(0, settings.autoRequeuesPerDay - await countAutoRequeuesSince(db, new Date(now.getTime() - 24 * 60 * 60_000)));
    return budget;
  };
  const requeue = async (jobs: readonly FailedCollectionJob[]) => {
    const requeued = await autoRequeueCollectionJobs(db, jobs.map((job) => job.id), now);
    budget = Math.max(0, (budget ?? 0) - requeued);
    return requeued;
  };

  for (const state of states.values()) {
    if (!state.pauseOrigin) continue;
    if (!repair) {
      problems.push({
        type: 'source-held', source: state.source, origin: state.pauseOrigin, pausedAt: state.pausedAt,
        nextCanaryAt: state.nextCanaryAt, canaryRunning: state.canaryJobId !== null, canaryFailures: state.canaryFailures,
      });
      continue;
    }
    // Tarefa nova de fonte pausada (a rodada da semana) também espera; o canário não.
    await setCollectionSourcePaused(db, state.source, true, now, state.canaryJobId);
    if (state.pauseOrigin !== 'supervisor') continue;

    if (state.canaryJobId !== null) {
      const progress = canaryProgress(await collectionJobProgress(db, state.canaryJobId), state.canaryAttempts ?? 0);
      if (progress === CanaryProgress.Waiting) continue;
      if (progress === CanaryProgress.Completed) {
        const jobs = await setCollectionSourcePaused(db, state.source, false, now);
        const left = await remainingBudget();
        const burstSince = new Date(new Date(state.pausedAt ?? at).getTime() - settings.burstWindowMs);
        const candidates = await sourceFailedCollectionJobsSince(db, state.source, burstSince,
          { maxAutoRequeues: settings.autoRequeuesPerJob, limit: left > 0 ? REQUEUE_CANDIDATES_LIMIT : 0 });
        const selected = candidates.length > 0
          ? requeueSelection(candidates, await openMunicipalWindows(db), left, { maxAutoRequeues: settings.autoRequeuesPerJob, transientOnly: false })
          : [];
        const requeued = await requeue(selected);
        await recordCollectionSourceResumed(db, state.source, now);
        problems.push({ type: 'source-resumed', source: state.source, jobs, requeued });
        continue;
      }
      const failed = progress === CanaryProgress.Failed;
      if (failed) await pauseCollectionJob(db, state.canaryJobId, now);
      const failures = state.canaryFailures + (failed ? 1 : 0);
      const nextCanaryAt = failed ? new Date(now.getTime() + canaryDelayMs(failures, settings)).toISOString() : at;
      await recordCanaryEnded(db, state.source, { failures, nextCanaryAt }, now);
      if (failed) problems.push({ type: 'source-canary-failed', source: state.source, failures, nextCanaryAt });
      continue;
    }

    if (!isCanaryDue(state, now)) continue;
    const canary = await releaseCanaryCollectionJob(db, state.source, now);
    if (canary) {
      await recordCanaryReleased(db, state.source, { jobId: canary.id, attempts: canary.attempts }, now);
      continue;
    }
    // Nada pausado para testar: a pausa não segura mais nada.
    await recordCollectionSourceResumed(db, state.source, now);
    problems.push({ type: 'source-resumed', source: state.source, jobs: 0, requeued: 0 });
  }

  if (!repair) return;
  const left = await remainingBudget();
  if (left === 0) return;
  const pausedSources = [...states.values()].filter((state) => state.pauseOrigin).map((state) => state.source);
  const candidates = await transientFailedCollectionJobs(db,
    { maxAutoRequeues: settings.autoRequeuesPerJob, excludeSources: pausedSources, limit: REQUEUE_CANDIDATES_LIMIT });
  if (candidates.length === 0) return;
  const selected = requeueSelection(candidates, await openMunicipalWindows(db), left,
    { maxAutoRequeues: settings.autoRequeuesPerJob, transientOnly: true });
  const requeued = await requeue(selected);
  if (requeued > 0) problems.push({ type: 'jobs-requeued', jobs: requeued, sources: [...new Set(selected.map((job) => job.source))].sort() });
}

async function lastPncpCompletion(db: TendersDb, kind: PncpJobKind): Promise<string | null> {
  const [row] = await db
    .select({ finishedAt: max(tenderCollectionJobs.finishedAt) })
    .from(tenderCollectionJobs)
    .where(and(
      eq(tenderCollectionJobs.kind, kind),
      eq(tenderCollectionJobs.source, PNCP_COVERAGE_SOURCE),
      eq(tenderCollectionJobs.state, 'CONCLUIDA'),
    ));
  return row?.finishedAt ?? null;
}

async function firstPncpQueuedAt(db: TendersDb, kind: PncpJobKind): Promise<string | null> {
  const [row] = await db
    .select({ createdAt: min(tenderCollectionJobs.createdAt) })
    .from(tenderCollectionJobs)
    .where(eq(tenderCollectionJobs.kind, kind));
  return row?.createdAt ?? null;
}

export interface SupervisionOptions {
  now: Date;
  /** Sem ela, só observa: não devolve tarefas nem pausa fontes (painel de administração). */
  repair: boolean;
  settings?: Partial<SupervisionSettings>;
}

/** Uma passada do supervisor; devolve os problemas encontrados (vazio quando está tudo bem). */
export async function superviseCollectionQueue(db: TendersDb, options: SupervisionOptions): Promise<QueueProblem[]> {
  const settings = { ...QUEUE_SUPERVISION, ...options.settings };
  const problems: QueueProblem[] = [];

  if (options.repair) {
    const stalled = await releaseStalledCollectionJobs(db, options.now, settings.stalledAfterMs);
    if (stalled.length > 0) problems.push({ type: 'stalled', jobs: stalled.length, sources: [...new Set(stalled.map((job) => job.source))].sort() });
  } else {
    const cutoff = new Date(options.now.getTime() - settings.stalledAfterMs).toISOString();
    const stalled = await db
      .select({ source: tenderCollectionJobs.source })
      .from(tenderCollectionJobs)
      .where(and(eq(tenderCollectionJobs.state, 'EXECUTANDO'), sql`${tenderCollectionJobs.heartbeatAt} < ${cutoff}`));
    if (stalled.length > 0) problems.push({ type: 'stalled', jobs: stalled.length, sources: [...new Set(stalled.map((row) => row.source))].sort() });
  }

  const states = await readCollectionSourceStates(db);
  if (states) {
    await superviseSources(db, options, settings, states, problems);
  } else {
    // Sem a migration 0042: a regra antiga (só pausa) e o aviso.
    problems.push({ type: 'source-state-missing' });
    const since = new Date(options.now.getTime() - settings.failureWindowMs).toISOString();
    for (const failing of failingSources(await sourceHealth(db, since), settings.failuresToPause)) {
      const paused = options.repair && await setCollectionSourcePaused(db, failing.source, true, options.now) > 0;
      problems.push({ type: paused ? 'source-paused' : 'source-failing', source: failing.source, failures: failing.failed, lastError: failing.lastError });
    }
  }

  for (const kind of PNCP_JOB_KINDS) {
    const firstQueuedAt = await firstPncpQueuedAt(db, kind);
    if (firstQueuedAt === null) continue;
    const lastCompletedAt = await lastPncpCompletion(db, kind);
    if (pncpIsLate(lastCompletedAt, firstQueuedAt, options.now, settings.pncpLateAfterMs)) {
      problems.push({ type: 'pncp-late', kind, lastCompletedAt, firstQueuedAt });
    }
  }
  return problems;
}

/**
 * Se a fila tem trabalho: tarefa vencida ou o dia de Brasília ainda sem a tarefa de editais do PNCP (o dia virou com a
 * fila parada, e só o plano da fila cria as tarefas do dia). O supervisor do PC religa a fila parada quando há trabalho.
 */
export interface QueueDemand {
  dueJobs: number;
  todayPlanned: boolean;
}

/** Código de saída de `queue demand` quando a fila não tem trabalho (0: tem). */
export const QUEUE_NO_DEMAND_EXIT_CODE = 4;

export function queueHasDemand(demand: QueueDemand): boolean {
  return demand.dueJobs > 0 || !demand.todayPlanned;
}

export async function readQueueDemand(db: TendersDb, now: Date): Promise<QueueDemand> {
  const todayKey = collectionJobKey('PNCP_DIARIA', PNCP_COVERAGE_SOURCE, { day: brasiliaDate(now) });
  return { dueJobs: await countDueCollectionJobs(db, now), todayPlanned: await collectionJobExists(db, todayKey) };
}

/**
 * Avisos da fila para o painel de administração, só lendo (sem reparo). Vazio
 * enquanto a migration 0032 não estiver aplicada: o painel continua de pé.
 */
export async function readQueueAlerts(db: TendersDb, now: Date): Promise<string[]> {
  try {
    return (await superviseCollectionQueue(db, { now, repair: false })).map(describeQueueProblem);
  } catch (error) {
    if (isUndefinedTableError(error)) return [];
    throw error;
  }
}

/** Texto curto de cada problema, para a notificação do Windows e o log. */
export function describeQueueProblem(problem: QueueProblem): string {
  switch (problem.type) {
    case 'stalled':
      return `${problem.jobs} tarefa(s) sem batimento devolvida(s) à fila: ${problem.sources.join(', ')}.`;
    case 'source-paused':
      return `Fonte ${problem.source} pausada após ${problem.failures} falhas${problem.nextCanaryAt ? `; primeiro teste em ${brasiliaTime(problem.nextCanaryAt)}` : ''}. `
        + `Último erro: ${problem.lastError ?? 'sem detalhe'}.`;
    case 'source-held':
      if (problem.origin === 'manual') {
        return `Fonte ${problem.source} pausada à mão${problem.pausedAt ? ` desde ${brasiliaTime(problem.pausedAt)}` : ''}; volta com queue resume.`;
      }
      return `Fonte ${problem.source} pausada pelo supervisor${problem.pausedAt ? ` desde ${brasiliaTime(problem.pausedAt)}` : ''}; `
        + (problem.canaryRunning
          ? 'teste em andamento.'
          : `próximo teste em ${problem.nextCanaryAt ? brasiliaTime(problem.nextCanaryAt) : 'breve'} (${problem.canaryFailures} teste(s) falharam).`);
    case 'source-resumed':
      return `Fonte ${problem.source} retomada: ${problem.jobs} tarefa(s) saíram da pausa e ${problem.requeued} que falharam voltaram à fila.`;
    case 'source-canary-failed':
      return `Fonte ${problem.source} continua fora: ${problem.failures} teste(s) seguidos falharam. Próximo teste em ${brasiliaTime(problem.nextCanaryAt)}.`;
    case 'jobs-requeued':
      return `${problem.jobs} tarefa(s) que falharam por queda do comando ou lote sem resultado voltaram à fila: ${problem.sources.join(', ')}.`;
    case 'source-state-missing':
      return 'Migration 0042 pendente: o supervisor só pausa as fontes; não testa nem retoma sozinho.';
    case 'source-failing':
      return `Fonte ${problem.source} com ${problem.failures} falhas seguidas. Último erro: ${problem.lastError ?? 'sem detalhe'}.`;
    case 'pncp-late': {
      const part = problem.kind === 'PNCP_CONTRATOS' ? 'Os contratos do PNCP' : 'A rotina do PNCP (editais)';
      return problem.lastCompletedAt
        ? `${part}: nada concluído desde ${problem.lastCompletedAt}.`
        : `${part}: nenhuma conclusão pela fila desde ${problem.firstQueuedAt ?? 'a ativação'}.`;
    }
  }
}

/** Instante em DD/MM HH:mm de Brasília, para os avisos. */
function brasiliaTime(instant: string): string {
  const [date = '', time = ''] = brasiliaDateTime(new Date(instant)).split('T');
  const [, month, day] = date.split('-');
  return `${day}/${month} ${time.slice(0, 5)}`;
}
