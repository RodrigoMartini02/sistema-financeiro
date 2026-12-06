import { useQueries } from '@tanstack/react-query';
import type { ContractSearchResult, NoticeSearchResult } from '../types';
import { tendersRequest } from '../services/tendersApi';
import { tendersQueryKeys } from '../services/queryKeys';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { useDebouncedValue } from './useDebouncedValue';
import { useCompetitorSummaries } from './useCompetitors';

interface SearchEntry {
  label: string;
  to: string;
}

export function useGlobalTenderSearch(text: string, sphere: CatalogSphere, active: boolean) {
  const term = useDebouncedValue(text.trim(), 400);
  const cnpj = cnpjFromSearchText(text);
  const enabled = active && !cnpj && term.length >= 3 && term === text.trim();
  const base = queryWithCatalogSphere(new URLSearchParams({ q: term, perPage: '4', page: '1' }).toString(), sphere);
  const options = { enabled, staleTime: 60_000, retry: false as const };
  const [notices, contracts, agencyResults] = useQueries({
    queries: [
      { ...options, queryKey: tendersQueryKeys.globalSearch(term, sphere, 'notices'),
        queryFn: ({ signal }) => tendersRequest<NoticeSearchResult>(`/notices?${base}`, { signal }) },
      { ...options, queryKey: tendersQueryKeys.globalSearch(term, sphere, 'contracts'),
        queryFn: ({ signal }) => tendersRequest<ContractSearchResult>(`/contracts?${base}`, { signal }) },
      { ...options, queryKey: tendersQueryKeys.globalSearch(term, sphere, 'agencies'),
        queryFn: ({ signal }) => tendersRequest<Array<{ cnpj: string; name: string }>>(`/search/agencies?${base}`, { signal }) },
    ],
  });
  const competitors = useCompetitorSummaries(sphere, enabled);
  const noticeItems = enabled ? notices.data?.items ?? [] : [];
  const contractItems = enabled ? contracts.data?.items ?? [] : [];
  const agencies = new Map<string, SearchEntry>();
  if (enabled) {
    for (const agency of agencyResults.data ?? []) {
      if (cnpjFromSearchText(agency.cnpj)) agencies.set(agency.cnpj, { label: agency.name, to: cnpjPagePath(agency.cnpj) });
    }
  }
  for (const record of [...noticeItems, ...contractItems]) {
    if (record.agencyCnpj && record.agencyName && cnpjFromSearchText(record.agencyCnpj)) {
      agencies.set(record.agencyCnpj, { label: record.agencyName, to: cnpjPagePath(record.agencyCnpj) });
    }
  }
  const competitorItems = enabled ? (competitors.data?.items ?? []).filter(({ cnpj: key, name }) =>
    name?.toLocaleLowerCase('pt-BR').includes(term.toLocaleLowerCase('pt-BR')) || key.includes(term)) : [];
  return {
    loading: enabled && (notices.isPending || contracts.isPending || agencyResults.isPending),
    groups: [
      { title: 'Editais', entries: noticeItems.map((item) => ({ label: item.procurementObject, to: `/editais/${item.id}` })) },
      { title: 'Contratos', entries: contractItems.map((item) => ({ label: item.contractObject, to: `/contratos/${encodeURIComponent(item.pncpControlNumber)}` })) },
      { title: 'Concorrentes', entries: competitorItems.slice(0, 4).map((item) => ({ label: item.name ?? item.cnpj, to: cnpjPagePath(item.cnpj) })) },
      { title: 'Órgãos', entries: [...agencies.values()].slice(0, 4) },
      { title: 'CNPJ', entries: cnpj ? [{ label: cnpj, to: cnpjPagePath(cnpj) }] : [] },
    ].filter(({ entries }) => entries.length > 0),
  };
}
