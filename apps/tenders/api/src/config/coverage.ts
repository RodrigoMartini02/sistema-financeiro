import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

export const MUNICIPAL_SPHERE = 'M';
export type TenderCoverage = 'municipal' | 'national';

export function readTenderCoverage(env: NodeJS.ProcessEnv, fallback: TenderCoverage = 'national'): TenderCoverage {
  const value = env['TENDERS_COVERAGE']?.trim() || fallback;
  if (value === 'municipal' || value === 'national') {
    return value;
  }
  throw new Error('TENDERS_COVERAGE deve ser municipal ou national.');
}

export function isCoveredSphere(coverage: TenderCoverage | undefined, sphere: unknown): boolean {
  return coverage !== 'municipal' || (typeof sphere === 'string' && sphere.trim().toUpperCase() === MUNICIPAL_SPHERE);
}

export function isCoveredPncpRecord(coverage: TenderCoverage | undefined, record: unknown): boolean {
  if (coverage !== 'municipal') {
    return true;
  }
  if (typeof record !== 'object' || record === null || !('orgaoEntidade' in record)) {
    return false;
  }
  const agency = record.orgaoEntidade;
  return typeof agency === 'object' && agency !== null && 'esferaId' in agency && isCoveredSphere(coverage, agency.esferaId);
}

export function noticeCoverageCondition(coverage: TenderCoverage | undefined, column: SQLWrapper): SQL | undefined {
  return coverage === 'municipal' ? sql`upper(btrim(${column})) = ${MUNICIPAL_SPHERE}` : undefined;
}
