import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { pncpPageUrl } from '../pncpEndpoints';
import { MUNICIPAL_SPHERE, type CatalogSphere } from '../config/coverage';
import type { TendersDb } from '../collector/database';
import { addCalendarDays, brasiliaDate } from '../collector/dates';
import { readMunicipalProgress, REFRESH_OPERATION } from '../collector/municipalProgress';
import { municipalSourceProfiles, type MunicipalDataset } from '../collector/municipalSources';
import { pendingQueryWindows, recordedQueryWindows, type QueryWindow, type RecordedQueryWindow } from '../collector/queryWindows';
import { tenderCollectionRuns } from '../db/schema';
import { BRAZILIAN_STATES, TENDER_MODALITY_IDS } from '../domains';
import { IBGE_MUNICIPALITIES } from './domainLists';

const PNCP_PAGES = { notices: 'editais', contracts: 'contratos' } as const;
export type SourceCoverageStatus = 'verified' | 'partial' | 'pending' | 'unavailable' | 'unknown';

export interface SearchCoverageSource {
  id: string;
  label: string;
  url: string;
  status: SourceCoverageStatus;
  confirmedAt: string | null;
  period?: QueryWindow;
}

interface SearchCoverageScope {
  dataset: MunicipalDataset;
  sphere: CatalogSphere;
  municipalities?: readonly string[];
  year?: number;
  states?: readonly string[];
  modalities?: readonly number[];
  publishedFrom?: string;
  publishedTo?: string;
}

export function coverageStatus(input: {
  confirmed: number;
  partial: boolean;
  unavailable: boolean;
  municipalityWide: boolean;
}): SourceCoverageStatus {
  if (input.unavailable) return 'unavailable';
  if (input.partial || (input.confirmed > 0 && !input.municipalityWide)) return 'partial';
  return input.confirmed > 0 ? 'verified' : 'pending';
}

async function readPncpNoticeCoverage(db: TendersDb, scope: SearchCoverageScope, now: Date): Promise<Pick<SearchCoverageSource, 'status' | 'confirmedAt' | 'period'>> {
  const unknown = { status: 'unknown', confirmedAt: null } as const;
  const yesterday = addCalendarDays(brasiliaDate(now), -1);
  // O ano da compra é uma referência para a consulta de cobertura. Datas de publicação, quando informadas, são independentes desse ano.
  const from = scope.publishedFrom ?? (scope.publishedTo || !scope.year ? undefined : `${scope.year}-01-01`);
  const end = scope.publishedTo ?? (scope.publishedFrom || !scope.year ? yesterday : `${scope.year}-12-31`);
  const to = end < yesterday ? end : yesterday;
  if (!from || from > to) return unknown;

  const selectedStates = scope.states?.length ? scope.states : BRAZILIAN_STATES;
  const municipalities = new Set(scope.municipalities);
  const unrestrictedLocation = !scope.states?.length && municipalities.size === 0;
  const states = municipalities.size === 0 ? selectedStates : [...new Set(IBGE_MUNICIPALITIES
    .filter((city) => municipalities.has(city.code) && selectedStates.includes(city.state)).map((city) => city.state))];
  if (states.length === 0) return unknown;

  const modalities = scope.modalities?.length ? scope.modalities : TENDER_MODALITY_IDS;
  const prefixes = ['publicacao', 'atualizacao'].flatMap((endpoint) => modalities.map((id) => `pncp/${endpoint}/${id}`));
  const keys = prefixes.flatMap((prefix) => ['*', ...states].map((state) => `${prefix}/${state}`));
  const collectionScopes = scope.sphere === MUNICIPAL_SPHERE ? ['municipal', MUNICIPAL_SPHERE, 'national'] : [scope.sphere, 'national'];
  const { type, details, finishedAt } = tenderCollectionRuns;
  const conditions = and(eq(type, 'INCREMENTAL'), isNotNull(finishedAt), sql`${details}->>'source' = 'pncp'`,
    inArray(sql`${details}->>'coverage'`, collectionScopes));
  const queryItems = sql`jsonb_array_elements(case when jsonb_typeof(${details}->'queries') = 'array' then ${details}->'queries' else '[]'::jsonb end) as item`;
  const matchesKey = sql`${JSON.stringify(keys)}::jsonb ? (item->>'key')`;
  const overlapping = db.select({ queries: sql<unknown>`jsonb_agg(item)`.as('queries') }).from(queryItems)
    .where(and(matchesKey, sql`item->>'from' <= ${to} and item->>'to' >= ${from}`)).having(sql`count(*) > 0`).as('overlapping');
  const rows = await db.select({ queries: overlapping.queries, finishedAt }).from(tenderCollectionRuns)
    .innerJoinLateral(overlapping, sql`true`).where(conditions);
  const confirmed = new Map<string, RecordedQueryWindow[]>();
  let confirmedAt: string | null = null;
  let attempted = false;
  let known = false;
  for (const row of rows) {
    for (const window of recordedQueryWindows(row)) {
      known = true;
      attempted ||= window.attempted ?? (window.completed || window.stoppedBy !== undefined);
      if (!window.completed) continue;
      const windows = confirmed.get(window.key) ?? [];
      windows.push(window);
      confirmed.set(window.key, windows);
      if (row.finishedAt && (!confirmedAt || row.finishedAt > confirmedAt)) confirmedAt = row.finishedAt;
    }
  }
  if (!known) {
    // Uma janela de outro período mostra que já existe histórico compatível, mas não cobre o período pesquisado.
    const [previous] = await db.select({ id: tenderCollectionRuns.id }).from(tenderCollectionRuns).where(and(conditions,
      sql`exists (select 1 from ${queryItems} where ${matchesKey}
        and item->>'from' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and item->>'to' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        and item->>'from' <= item->>'to')`)).limit(1);
    known = previous !== undefined;
  }

  const period = { from, to };
  const complete = prefixes.every((prefix) => {
    const allStates = confirmed.get(`${prefix}/*`) ?? [];
    const remaining = pendingQueryWindows(period, allStates);
    return remaining.length === 0 || (!unrestrictedLocation && remaining.every((gap) =>
      states.every((state) => pendingQueryWindows(gap, confirmed.get(`${prefix}/${state}`) ?? []).length === 0)));
  });
  return { status: complete ? 'verified' : attempted || confirmed.size > 0 ? 'partial' : known ? 'pending' : 'unknown', confirmedAt, period };
}

export async function readSearchCoverage(db: TendersDb, scope: SearchCoverageScope, now: Date) {
  const pncp: SearchCoverageSource = { id: 'pncp', label: 'PNCP', url: pncpPageUrl(`/app/${PNCP_PAGES[scope.dataset]}`),
    ...(scope.dataset === 'notices' ? await readPncpNoticeCoverage(db, scope, now) : { status: 'unknown', confirmedAt: null }) };
  const municipalityCode = scope.municipalities?.length === 1 ? scope.municipalities[0] : undefined;
  const municipality = municipalityCode ? IBGE_MUNICIPALITIES.find((city) => city.code === municipalityCode &&
    (!scope.states?.length || scope.states.includes(city.state))) : undefined;
  if (scope.sphere !== MUNICIPAL_SPHERE || !municipality) return { sources: [pncp] };

  const profiles = Object.entries(municipalSourceProfiles).filter(([, profile]) => profile.covers(municipality) &&
    (scope.year === undefined || profile.throughYear === undefined || scope.year <= profile.throughYear));
  if (profiles.length === 0) return { sources: [pncp] };
  if (!scope.year) {
    const sources = profiles.map(([id, profile]): SearchCoverageSource => ({
      id, label: profile.label, url: profile.url, status: 'unknown', confirmedAt: null,
    }));
    return { sources: [pncp, ...sources] };
  }
  const currentYear = Number(brasiliaDate(now).slice(0, 4));
  const { attempts, confirmed } = await readMunicipalProgress(db, {
    municipality: municipality.code, dataset: scope.dataset, year: scope.year,
  });
  const sources = profiles.map(([id, profile]): SearchCoverageSource => {
    const matches = (row: (typeof attempts)[number]) => row.details['source'] === id;
    const lastAttempts = attempts.filter(matches);
    const known = confirmed.filter(matches);
    const lastConfirmed = known.map(({ finishedAt }) => finishedAt).filter((value): value is string => value !== null).sort().at(-1) ?? null;
    const latest = new Map<string, (typeof attempts)[number]>();
    for (const row of lastAttempts) {
      if (row.id > (latest.get(row.window)?.id ?? 0)) latest.set(row.window, row);
    }
    const unavailable = [...latest.values()].some(({ details }) => details['sourceUnavailable'] !== undefined);
    const hasIncomplete = [...latest.values()].some(({ recordsRead, status, details }) => details['completed'] !== true &&
      (known.length > 0 ? status !== 'EXECUTANDO' : recordsRead > 0 && status === 'PARCIAL'));
    const fresh = known.some((row) => {
      const cadence = row.details['cadenceMinutes'];
      return row.operation === REFRESH_OPERATION && row.finishedAt && typeof cadence === 'number' &&
        now.getTime() - Date.parse(row.finishedAt) <= cadence * 60_000;
    });
    return {
      id, label: profile.label, url: profile.url, confirmedAt: lastConfirmed,
      status: lastAttempts.length === 0 ? 'unknown' : coverageStatus({ confirmed: known.length, unavailable, municipalityWide: !profile.requiresAgency,
        partial: hasIncomplete || (scope.year === currentYear && known.length > 0 && !fresh) }),
    };
  });
  return { sources: [pncp, ...sources] };
}
