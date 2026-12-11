import type { CnpjPartner, CnpjSummary, CnpjWinnerItem, Paginated } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import type { CnpjTab } from '../utils/cnpjPage';
import { tendersSummaryRequest } from './tendersApi';

// Página do CNPJ: o resumo e as licitações vencidas. O CNPJ vai com os 14 dígitos, sem pontuação.

export function fetchCnpjSummary(cnpj: string, sphere: CatalogSphere, signal: AbortSignal): Promise<CnpjSummary> {
  const query = queryWithCatalogSphere('compact=1', sphere);
  return tendersSummaryRequest<CnpjSummary>(`/cnpj/${cnpj}?${query}`, signal);
}

export function fetchCnpjPartners(cnpj: string, role: CnpjTab, sphere: CatalogSphere, signal: AbortSignal): Promise<CnpjPartner[]> {
  const query = `role=${role}`;
  return tendersSummaryRequest<CnpjPartner[]>(`/cnpj/${cnpj}/partners?${queryWithCatalogSphere(query, sphere)}`, signal);
}

export function fetchCnpjWinners(cnpj: string, page: number, perPage: number, signal?: AbortSignal): Promise<Paginated<CnpjWinnerItem>> {
  return tendersSummaryRequest<Paginated<CnpjWinnerItem>>(`/cnpj/${cnpj}/winners?page=${page}&perPage=${perPage}`, signal, 24_000);
}
