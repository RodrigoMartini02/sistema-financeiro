import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

export const MUNICIPAL_SPHERE = 'M';
export type TenderCoverage = 'municipal' | 'national';
export type CatalogSphere = 'M' | 'E' | 'F';
export type PilotSphere = Exclude<CatalogSphere, 'M'>;
export type TenderReadScope = TenderCoverage | CatalogSphere;

export function isCatalogSphere(value: unknown): value is CatalogSphere {
  return value === 'M' || value === 'E' || value === 'F';
}

export function sphereForScope(scope: TenderReadScope | undefined): CatalogSphere | undefined {
  if (scope === 'municipal') return MUNICIPAL_SPHERE;
  return isCatalogSphere(scope) ? scope : undefined;
}

export function readTenderCoverage(env: NodeJS.ProcessEnv, fallback: TenderCoverage = 'national'): TenderCoverage {
  const value = env['TENDERS_COVERAGE']?.trim() || fallback;
  if (value === 'municipal' || value === 'national') {
    return value;
  }
  throw new Error('TENDERS_COVERAGE deve ser municipal ou national.');
}

export function isCoveredSphere(coverage: TenderReadScope | undefined, sphere: unknown): boolean {
  const expected = sphereForScope(coverage);
  return expected === undefined || (typeof sphere === 'string' && sphere.trim().toUpperCase() === expected);
}

export function isCoveredPncpRecord(coverage: TenderReadScope | undefined, record: unknown): boolean {
  if (sphereForScope(coverage) === undefined) {
    return true;
  }
  if (typeof record !== 'object' || record === null || !('orgaoEntidade' in record)) {
    return false;
  }
  const agency = record.orgaoEntidade;
  return typeof agency === 'object' && agency !== null && 'esferaId' in agency && isCoveredSphere(coverage, agency.esferaId);
}

export function noticeCoverageCondition(coverage: TenderReadScope | undefined, column: SQLWrapper): SQL | undefined {
  const sphere = sphereForScope(coverage);
  return sphere ? sql`upper(btrim(${column})) = ${sphere}` : undefined;
}
