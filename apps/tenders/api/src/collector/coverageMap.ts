import { asc, count, sql } from 'drizzle-orm';
import { tenderCoverage } from '../db/schema';
import type { CoverageStatus } from '../domains';
import { IBGE_MUNICIPALITIES, type Municipality } from '../services/domainLists';
import type { TendersDb } from './database';
import { MunicipalSource, municipalSourceProfiles } from './municipalSources';

// Mapa de cobertura (coleta_cobertura): para cada município do IBGE, quais
// fontes publicam as compras dele e até que data a coleta chegou. O PNCP cobre
// todos por lei, mas municípios de até 20 mil habitantes só são obrigados a
// partir de abril de 2027 (Lei 14.133, art. 176); os TCEs e os diários
// oficiais cobrem o que não chega ao PNCP.

export const COVERAGE_CHANNELS = ['PNCP', 'TCE', 'DIARIO', 'PORTAL'] as const;
export type CoverageChannel = (typeof COVERAGE_CHANNELS)[number];

export interface CoverageSourceProfile {
  /** Mesmo nome usado como `fonte` na fila (coleta_tarefa). */
  id: string;
  label: string;
  channel: CoverageChannel;
  covers: (city: Municipality) => boolean;
  /** Fonte conhecida, mas que recusa a consulta automática (fica BLOQUEADA no mapa). */
  blocked?: boolean;
}

export const PNCP_COVERAGE_SOURCE = 'pncp';
const SAO_PAULO_CITY = '3550308';
const BRASILIA = '5300108';
const MARIANOPOLIS = '1712504';

/** Associações de municípios publicadas no SIGPub (diariomunicipal.com.br), por UF. */
export const SIGPUB_STATES = ['AL', 'CE', 'GO', 'MG', 'PA', 'PB', 'PE', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS'] as const;

const inStates = (states: readonly string[]) => (city: Municipality) => states.includes(city.state);

const diarySources: CoverageSourceProfile[] = [
  { id: 'diario-sigpub', label: 'Diários municipais (SIGPub)', channel: 'DIARIO', covers: inStates(SIGPUB_STATES) },
  { id: 'diario-dom-sc', label: 'DOM/SC', channel: 'DIARIO', covers: inStates(['SC']) },
  { id: 'diario-famem', label: 'FAMEM (MA)', channel: 'DIARIO', covers: inStates(['MA']) },
  { id: 'diario-assomasul', label: 'ASSOMASUL (MS)', channel: 'DIARIO', covers: inStates(['MS']) },
  { id: 'diario-ioes', label: 'DOM-ES (IOES)', channel: 'DIARIO', covers: inStates(['ES']) },
  { id: 'diario-amm-mt', label: 'Diário dos municípios de MT', channel: 'DIARIO', covers: inStates(['MT']) },
  { id: 'diario-dodf', label: 'DODF', channel: 'DIARIO', covers: (city) => city.code === BRASILIA },
  { id: 'diario-marianopolis', label: 'Diário de Marianópolis do Tocantins', channel: 'DIARIO', covers: (city) => city.code === MARIANOPOLIS },
];

const blockedSources: CoverageSourceProfile[] = [
  { id: 'tce-sc', label: 'TCE-SC', channel: 'TCE', covers: inStates(['SC']), blocked: true },
  { id: 'tcm-sp', label: 'TCM-SP', channel: 'TCE', covers: (city) => city.code === SAO_PAULO_CITY, blocked: true },
];

/** Todas as fontes do mapa: PNCP, os TCEs integrados (municipalSources.ts), os diários e as bloqueadas. */
export function coverageSources(): CoverageSourceProfile[] {
  const tces = Object.values(MunicipalSource).map((source): CoverageSourceProfile => ({
    id: source,
    label: municipalSourceProfiles[source].label,
    channel: source === MunicipalSource.Petropolis ? 'PORTAL' : 'TCE',
    covers: municipalSourceProfiles[source].covers,
  }));
  return [
    { id: PNCP_COVERAGE_SOURCE, label: 'PNCP', channel: 'PNCP', covers: () => true },
    ...tces,
    ...diarySources,
    ...blockedSources,
  ];
}

export interface PlannedCoverageRow {
  municipalityCode: string;
  source: string;
  status: CoverageStatus;
}

/** Linhas iniciais do mapa: uma por município e fonte que o cobre; as bloqueadas já entram como BLOQUEADA. */
export function plannedCoverageRows(
  cities: readonly Municipality[] = IBGE_MUNICIPALITIES,
  sources: readonly CoverageSourceProfile[] = coverageSources(),
): PlannedCoverageRow[] {
  return cities.flatMap((city) => sources
    .filter((source) => source.covers(city))
    .map((source) => ({ municipalityCode: city.code, source: source.id, status: source.blocked ? 'BLOQUEADA' : 'PENDENTE' })));
}

export interface StateCoverageGap {
  state: string;
  municipalities: number;
  /** Com ao menos um TCE ou diário consultável além do PNCP. */
  withLocalSource: number;
  /** Só o PNCP: o que não for publicado lá fica de fora. */
  onlyPncp: string[];
}

/** Por UF, os municípios que dependem só do PNCP (o que falta cobrir). */
export function coverageGapsByState(
  cities: readonly Municipality[] = IBGE_MUNICIPALITIES,
  sources: readonly CoverageSourceProfile[] = coverageSources(),
): StateCoverageGap[] {
  const local = sources.filter((source) => source.channel !== 'PNCP' && !source.blocked);
  const byState = new Map<string, StateCoverageGap>();
  for (const city of cities) {
    const gap = byState.get(city.state) ?? { state: city.state, municipalities: 0, withLocalSource: 0, onlyPncp: [] };
    gap.municipalities += 1;
    if (local.some((source) => source.covers(city))) {
      gap.withLocalSource += 1;
    } else {
      gap.onlyPncp.push(city.code);
    }
    byState.set(city.state, gap);
  }
  return [...byState.values()].sort((a, b) => a.state.localeCompare(b.state));
}

const SEED_CHUNK = 1_000;

/** Grava as linhas que ainda não existem; não mexe nas que já têm situação. Devolve quantas entraram. */
export async function seedCoverage(db: TendersDb, rows: readonly PlannedCoverageRow[]): Promise<number> {
  let inserted = 0;
  for (let start = 0; start < rows.length; start += SEED_CHUNK) {
    const created = await db
      .insert(tenderCoverage)
      .values(rows.slice(start, start + SEED_CHUNK).map((row) => ({ ...row })))
      .onConflictDoNothing()
      .returning({ source: tenderCoverage.source });
    inserted += created.length;
  }
  return inserted;
}

export interface CoverageUpdate {
  source: string;
  municipalityCodes: readonly string[];
  status: CoverageStatus;
  /** Último dia coletado; o mapa guarda o maior já visto. */
  collectedThrough?: string;
  now: Date;
  details?: Record<string, unknown>;
}

/** Atualiza a situação de uma fonte para os municípios do recorte coletado. */
export async function recordCoverage(db: TendersDb, update: CoverageUpdate): Promise<void> {
  if (update.municipalityCodes.length === 0) {
    return;
  }
  const now = update.now.toISOString();
  const collectedThrough = update.collectedThrough ?? null;
  await db
    .insert(tenderCoverage)
    .values(update.municipalityCodes.map((municipalityCode) => ({
      municipalityCode,
      source: update.source,
      status: update.status,
      collectedThrough,
      lastCollectedAt: now,
      details: update.details ?? {},
      updatedAt: now,
    })))
    .onConflictDoUpdate({
      target: [tenderCoverage.municipalityCode, tenderCoverage.source],
      set: {
        status: sql`excluded.situacao`,
        collectedThrough: sql`GREATEST(${tenderCoverage.collectedThrough}, excluded.coletado_ate)`,
        lastCollectedAt: sql`excluded.ultima_coleta_em`,
        details: sql`${tenderCoverage.details} || excluded.detalhes`,
        updatedAt: sql`excluded.atualizada_em`,
      },
    });
}

export interface CoverageSummaryRow {
  source: string;
  status: CoverageStatus;
  municipalities: number;
  collectedThrough: string | null;
}

/** Quantos municípios em cada situação por fonte, com a data mais antiga coletada. */
export async function coverageSummary(db: TendersDb): Promise<CoverageSummaryRow[]> {
  return db
    .select({
      source: tenderCoverage.source,
      status: tenderCoverage.status,
      municipalities: count(),
      collectedThrough: sql<string | null>`min(${tenderCoverage.collectedThrough})::text`,
    })
    .from(tenderCoverage)
    .groupBy(tenderCoverage.source, tenderCoverage.status)
    .orderBy(asc(tenderCoverage.source), asc(tenderCoverage.status));
}
