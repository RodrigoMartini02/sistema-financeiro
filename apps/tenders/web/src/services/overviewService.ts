import type { DashboardActivityView, DashboardInsightsView, DashboardMainView, DomainLists } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

// Dashboard e listas de apoio (modalidades, UFs e municípios).

export function fetchDashboard(sphere: CatalogSphere, signal: AbortSignal, section: 'activity'): Promise<DashboardActivityView | DashboardMainView>;
export function fetchDashboard(sphere: CatalogSphere, signal: AbortSignal, section: 'insights'): Promise<DashboardInsightsView>;
export function fetchDashboard(sphere: CatalogSphere, signal: AbortSignal, section: 'activity' | 'insights') {
  const query = queryWithCatalogSphere(`compact=1&section=${section}`, sphere);
  return tendersSummaryRequest<DashboardActivityView | DashboardMainView | DashboardInsightsView>(`/dashboard?${query}`, signal);
}

export interface SearchCoverage {
  sources: Array<{
    id: string;
    label: string;
    url: string;
    status: 'verified' | 'partial' | 'pending' | 'unavailable' | 'unknown';
    confirmedAt: string | null;
    period?: { from: string; to: string };
  }>;
}

export function fetchSearchCoverage(query: string): Promise<SearchCoverage> {
  return tendersRequest<SearchCoverage>(`/collection/search-coverage?${query}`);
}

export function fetchDomainLists(): Promise<DomainLists> {
  return tendersRequest<DomainLists>('/domains');
}
