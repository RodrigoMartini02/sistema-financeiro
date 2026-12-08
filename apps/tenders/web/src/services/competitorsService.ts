import type { Competitor, CompetitorList, CompetitorSummaryList } from '../types';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

// Concorrentes monitorados da pessoa na conta (plano .plans/licitacoes-4-concorrentes-monitorados.md). A lista é só do
// Postgres; os números de cada concorrente vêm do armazém de contratos e podem responder "atualizando" (503).

export function fetchCompetitors(signal?: AbortSignal): Promise<CompetitorList> {
  return tendersRequest<CompetitorList>('/competitors', { signal });
}

export function fetchCompetitorSummaries(sphere: CatalogSphere, signal?: AbortSignal): Promise<CompetitorSummaryList> {
  return tendersRequest<CompetitorSummaryList>(`/competitors/summary?${queryWithCatalogSphere('', sphere)}`, { signal });
}

/** Idempotente: quem já acompanha o CNPJ continua como está. */
export function addCompetitor(body: { cnpj: string; nickname?: string }): Promise<Competitor> {
  return tendersRequest<Competitor>('/competitors', { method: 'POST', body: JSON.stringify(body) });
}

/** Campo ausente mantém; apelido vazio limpa. */
export function patchCompetitor(cnpj: string, changes: { nickname?: string | null; notify?: boolean }): Promise<Competitor> {
  return tendersRequest<Competitor>(`/competitors/${cnpj}`, { method: 'PATCH', body: JSON.stringify(changes) });
}

export function removeCompetitor(cnpj: string): Promise<{ cnpj: string }> {
  return tendersRequest<{ cnpj: string }>(`/competitors/${cnpj}`, { method: 'DELETE' });
}

export interface SupplierSuggestion {
  cnpj: string;
  name: string | null;
  contracts: number;
}

export function fetchCompetitorSuppliers(name: string, sphere: CatalogSphere, signal: AbortSignal) {
  return tendersRequest<SupplierSuggestion[]>(`/competitors/suppliers?${queryWithCatalogSphere(new URLSearchParams({ q: name }).toString(), sphere)}`, { signal });
}

export function fetchCompetitorSuggestions(sphere: CatalogSphere) {
  return tendersRequest<SupplierSuggestion[]>(`/competitors/suggestions?${queryWithCatalogSphere('', sphere)}`);
}

export function fetchCompetitorTrends(cnpj: string, sphere: CatalogSphere, signal: AbortSignal) {
  return tendersSummaryRequest<{ byState: Array<{ label: string; count: number }>; byMonth: Array<{ label: string; count: number }> }>(
    `/competitors/${cnpj}/trends?${queryWithCatalogSphere('', sphere)}`, signal);
}
