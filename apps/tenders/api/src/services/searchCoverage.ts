import { MUNICIPAL_SPHERE, type CatalogSphere } from '../config/coverage';
import type { TendersDb } from '../collector/database';
import { brasiliaDate } from '../collector/dates';
import { readMunicipalProgress, REFRESH_OPERATION } from '../collector/municipalProgress';
import { municipalSourceProfiles, type MunicipalDataset } from '../collector/municipalSources';
import { IBGE_MUNICIPALITIES } from './domainLists';

const PNCP_PAGES = { notices: 'editais', contracts: 'contratos' } as const;
export type SourceCoverageStatus = 'verified' | 'partial' | 'pending' | 'unavailable' | 'unknown';

export interface SearchCoverageSource {
  id: string;
  label: string;
  url: string;
  status: SourceCoverageStatus;
  confirmedAt: string | null;
}

interface SearchCoverageScope {
  dataset: MunicipalDataset;
  sphere: CatalogSphere;
  municipality?: string;
  year?: number;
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

export async function readSearchCoverage(db: TendersDb, scope: SearchCoverageScope, now: Date) {
  const pncp: SearchCoverageSource = { id: 'pncp', label: 'PNCP', url: `https://pncp.gov.br/app/${PNCP_PAGES[scope.dataset]}`,
    status: 'unknown', confirmedAt: null };
  const municipality = IBGE_MUNICIPALITIES.find((city) => city.code === scope.municipality);
  if (scope.sphere !== MUNICIPAL_SPHERE || !municipality) return { sources: [pncp] };

  const profiles = Object.entries(municipalSourceProfiles).filter(([, profile]) => profile.covers(municipality) &&
    (scope.year === undefined || profile.throughYear === undefined || scope.year <= profile.throughYear));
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
