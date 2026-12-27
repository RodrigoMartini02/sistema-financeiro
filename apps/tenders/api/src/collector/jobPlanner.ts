import { brasiliaDate } from './dates';
import { PNCP_COVERAGE_SOURCE, SIGPUB_STATES } from './coverageMap';
import type { CollectionJobSlice } from '../db/schema';
import { COLLECTION_JOB_PRIORITY, collectionJobKey, type NewCollectionJob, type OpenCollectionJob } from './jobQueue';
import { MunicipalSource, municipalHistoryWindows, type MunicipalWindow } from './municipalSources';
import { DIARY_BACKLOG_SOURCE, DIARY_COLLECTION_SOURCES, REGIONAL_DIARY_SOURCES } from './jobCommands';

// O que entra na fila a cada rodada. As chaves repetem o recorte, então
// planejar de novo no mesmo dia não duplica nada: só entram as tarefas novas.
//   - PNCP: por dia, a parte de editais (prioridade máxima) e, logo depois, a de contratos.
//   - Diários: coleta de cada UF por ano (o ano corrente todo dia, os fechados uma vez),
//     o arquivamento no R2 e a publicação do que está no R2, uma por UF e por dia;
//     o acervo antigo de cada UF, uma tarefa por mês que volta à fila até esvaziar.
//   - TCEs: histórico de cada município desde 2021, uma vez por ano fechado; o
//     ano corrente volta à fila toda semana.

/** UFs com diários guardados no R2 pelos coletores (SIGPub, DOM/SC e os regionais). */
export const DIARY_STATES = [...new Set([...SIGPUB_STATES, 'AC', 'AP', 'DF', 'ES', 'MA', 'MS', 'MT', 'SC', 'TO'])].sort();

/** A publicação lê o acervo inteiro do R2 sob uma trava só: uma fonte para todas as UFs. */
export const DIARY_PUBLICATION_SOURCE = 'diarios-r2';
const FIRST_HISTORY_YEAR = 2021;
const DAY_MS = 86_400_000;

/** Segunda-feira da semana do dia (AAAA-MM-DD), para a chave semanal. */
export function weekStart(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  const sinceMonday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/** Anos do histórico, de 2021 ao corrente. */
export function historyYears(now: Date): number[] {
  const year = Number(brasiliaDate(now).slice(0, 4));
  return Array.from({ length: year - FIRST_HISTORY_YEAR + 1 }, (_, index) => FIRST_HISTORY_YEAR + index);
}

/**
 * `agencyWindows`: janelas das fontes que precisam do órgão (TCE-RN), montadas
 * a partir do cadastro da própria fonte (queueCli plan).
 */
export function plannedCollectionJobs(
  now: Date,
  sources: readonly MunicipalSource[] = Object.values(MunicipalSource),
  agencyWindows: readonly MunicipalWindow[] = [],
): NewCollectionJob[] {
  const today = brasiliaDate(now);
  const year = Number(today.slice(0, 4));
  const week = weekStart(today);
  const pncp: NewCollectionJob = {
    kind: 'PNCP_DIARIA',
    source: PNCP_COVERAGE_SOURCE,
    slice: { day: today },
    priority: COLLECTION_JOB_PRIORITY.pncpDaily,
  };
  const pncpContracts: NewCollectionJob = {
    kind: 'PNCP_CONTRATOS',
    source: PNCP_COVERAGE_SOURCE,
    slice: { day: today },
    priority: COLLECTION_JOB_PRIORITY.pncpContracts,
  };
  const diaries = DIARY_STATES.map((state): NewCollectionJob => ({
    kind: 'DIARIO_PUBLICACAO',
    source: DIARY_PUBLICATION_SOURCE,
    slice: { state, day: today },
    priority: COLLECTION_JOB_PRIORITY.recentDiaries,
  }));
  const backlog = DIARY_STATES.map((state): NewCollectionJob => ({
    kind: 'DIARIO_PUBLICACAO',
    source: DIARY_BACKLOG_SOURCE,
    slice: { state, month: today.slice(0, 7) },
    priority: COLLECTION_JOB_PRIORITY.diaryBacklog,
  }));
  const municipal = [...municipalHistoryWindows(sources, year), ...agencyWindows]
    .filter((window) => window.year >= FIRST_HISTORY_YEAR)
    .map((window): NewCollectionJob => ({
      kind: 'FONTE_MUNICIPAL',
      source: window.source,
      slice: {
        state: window.municipality.state,
        municipality: window.municipality.code,
        year: window.year,
        ...(window.agencyCode ? { agency: window.agencyCode } : {}),
        ...(window.year === year ? { day: week } : {}),
      },
      priority: window.year === year ? COLLECTION_JOB_PRIORITY.municipalSources : COLLECTION_JOB_PRIORITY.history,
    }));
  const collectors: Array<{ source: string; state?: string }> = [
    ...SIGPUB_STATES.map((state) => ({ source: DIARY_COLLECTION_SOURCES.sigpub, state })),
    ...Object.entries(REGIONAL_DIARY_SOURCES).map(([state, source]) => ({ source, state })),
    { source: DIARY_COLLECTION_SOURCES.domSc, state: 'SC' },
  ];
  const diaryCollection = collectors.flatMap(({ source, state }) => {
    return historyYears(now).map((collectedYear): NewCollectionJob => ({
      kind: 'DIARIO_COLETA',
      source,
      slice: { ...(state ? { state } : {}), year: collectedYear, ...(collectedYear === year ? { day: today } : {}) },
      priority: collectedYear === year ? COLLECTION_JOB_PRIORITY.recentDiaries : COLLECTION_JOB_PRIORITY.history,
    }));
  });
  const archive: NewCollectionJob = {
    kind: 'DIARIO_COLETA',
    source: DIARY_COLLECTION_SOURCES.archive,
    slice: { day: today },
    priority: COLLECTION_JOB_PRIORITY.recentDiaries,
  };
  return [pncp, pncpContracts, ...diaryCollection, archive, ...diaries, ...backlog, ...municipal];
}

/** Janela de leitura de um recorte municipal (fonte, município, ano e órgão); recorte sem município ou ano não tem. */
function municipalRoundWindow(source: string, slice: CollectionJobSlice | undefined): string | null {
  if (!slice?.municipality || slice.year === undefined) return null;
  return [source, slice.municipality, slice.year, slice.agency ?? ''].join('|');
}

export interface FilteredCollectionPlan {
  jobs: NewCollectionJob[];
  /** Rodadas do ano corrente que ficaram fora porque outra rodada da mesma janela ainda está aberta. */
  skippedOpenRounds: number;
}

/**
 * Tira do plano a rodada semanal do ano corrente (FONTE_MUNICIPAL com `day`) quando a mesma janela já tem uma tarefa
 * aberta de outra rodada: a aberta lê o ano inteiro quando rodar, e duas no mesmo lote gastariam tentativas juntas.
 * Anos fechados e os outros tipos passam sem mudança.
 */
export function withoutOpenMunicipalRounds(
  planned: readonly NewCollectionJob[],
  open: readonly OpenCollectionJob[],
): FilteredCollectionPlan {
  const openKeysByWindow = new Map<string, Set<string>>();
  for (const job of open) {
    if (job.kind !== 'FONTE_MUNICIPAL') continue;
    const window = municipalRoundWindow(job.source, job.slice);
    if (!window) continue;
    openKeysByWindow.set(window, (openKeysByWindow.get(window) ?? new Set<string>()).add(job.key));
  }
  const jobs = planned.filter((job) => {
    if (job.kind !== 'FONTE_MUNICIPAL' || job.slice?.day === undefined) return true;
    const window = municipalRoundWindow(job.source, job.slice);
    const openKeys = window ? openKeysByWindow.get(window) : undefined;
    if (!openKeys) return true;
    // A própria rodada já na fila segue no plano: o enfileiramento ignora a chave repetida.
    return openKeys.has(collectionJobKey(job.kind, job.source, job.slice));
  });
  return { jobs, skippedOpenRounds: planned.length - jobs.length };
}
