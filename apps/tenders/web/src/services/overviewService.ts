import type { DashboardMainView, DomainLists, ExpiringContractsView } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

// Dashboard e listas de apoio (modalidades, UFs e municípios).

export function fetchDashboard(sphere: CatalogSphere, signal: AbortSignal): Promise<DashboardMainView> {
  return tendersSummaryRequest<DashboardMainView>(`/dashboard?${queryWithCatalogSphere('compact=1', sphere)}`, signal);
}

export interface SearchCoverage {
  sources: Array<{
    id: string;
    label: string;
    url: string;
    status: 'verified' | 'partial' | 'pending' | 'unavailable' | 'unknown';
    confirmedAt: string | null;
  }>;
}

export function fetchSearchCoverage(query: string): Promise<SearchCoverage> {
  return tendersRequest<SearchCoverage>(`/collection/search-coverage?${query}`);
}

export function fetchDomainLists(): Promise<DomainLists> {
  return tendersRequest<DomainLists>('/domains');
}

/** Contratos que vencem em 30, 60 e 90 dias (lê o armazém de contratos, por isso fica fora do painel). */
export function fetchExpiringContracts(sphere: CatalogSphere): Promise<ExpiringContractsView> {
  return tendersRequest<ExpiringContractsView>(`/dashboard/contracts?${queryWithCatalogSphere('', sphere)}`);
}
