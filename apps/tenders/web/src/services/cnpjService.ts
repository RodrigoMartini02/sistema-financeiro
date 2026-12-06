import type { CnpjPartner, CnpjSummary, CnpjWinnerItem, Paginated } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import type { CnpjTab } from '../utils/cnpjPage';
import { tendersRequest } from './tendersApi';

// Página do CNPJ: o resumo e as licitações vencidas. O CNPJ vai com os 14 dígitos, sem pontuação.

export function fetchCnpjSummary(cnpj: string, sphere?: CatalogSphere): Promise<CnpjSummary> {
  const query = sphere ? queryWithCatalogSphere('compact=1', sphere) : 'compact=1';
  return tendersRequest<CnpjSummary>(`/cnpj/${cnpj}?${query}`);
}

export function fetchCnpjPartners(cnpj: string, role: CnpjTab, sphere?: CatalogSphere): Promise<CnpjPartner[]> {
  const query = `role=${role}`;
  return tendersRequest<CnpjPartner[]>(`/cnpj/${cnpj}/partners?${sphere ? queryWithCatalogSphere(query, sphere) : query}`);
}

export function fetchCnpjWinners(cnpj: string, page: number, perPage: number): Promise<Paginated<CnpjWinnerItem>> {
  return tendersRequest<Paginated<CnpjWinnerItem>>(`/cnpj/${cnpj}/winners?page=${page}&perPage=${perPage}`);
}
