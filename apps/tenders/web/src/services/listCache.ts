import type { QueryClient } from '@tanstack/react-query';
import type { ContractListItem, ContractSearchResult, NoticeListItem, NoticeSearchResult } from '../types';
import { isListPageKey, tendersQueryKeys } from './queryKeys';

function patchPage<Item, Page extends { items: Item[] }>(
  page: Page | undefined,
  matches: (item: Item) => boolean,
  patch: (item: Item) => Item,
): Page | undefined {
  if (!page?.items.some(matches)) return page;
  return { ...page, items: page.items.map((item) => matches(item) ? patch(item) : item) };
}

export function patchCachedNotice(queryClient: QueryClient, noticeId: number, patch: (notice: NoticeListItem) => NoticeListItem): void {
  queryClient.setQueriesData<NoticeSearchResult>({ queryKey: tendersQueryKeys.noticeListPages }, (data) =>
    patchPage(data, (notice) => notice.id === noticeId, patch),
  );
}

export function patchCachedContract(
  queryClient: QueryClient,
  contractKey: string,
  patch: (contract: ContractListItem) => ContractListItem,
): void {
  queryClient.setQueriesData<ContractSearchResult>({ queryKey: tendersQueryKeys.contractListPages }, (data) =>
    patchPage(data, (contract) => contract.pncpControlNumber === contractKey, patch),
  );
}

/** A consulta da lista é só dos favoritos (a tela Favoritos ou o filtro "Só favoritos")? */
export function listDependsOnFavorites(apiQuery: string): boolean {
  const params = new URLSearchParams(apiQuery);
  return params.get('favoritesOnly') === 'true' || params.getAll('trackingStatus').includes('INTERESSE');
}

/** Uma etapa nova pode alterar quais editais entram na consulta? */
export function listDependsOnTracking(apiQuery: string): boolean {
  const params = new URLSearchParams(apiQuery);
  return params.has('trackingStatus') || params.get('hideDiscarded') === 'true';
}

export function invalidateGroupExceptLists(
  queryClient: QueryClient,
  group: typeof tendersQueryKeys.notices | typeof tendersQueryKeys.contracts,
  listDependsOnChange: (apiQuery: string) => boolean,
): Promise<void> {
  return queryClient.invalidateQueries({
    queryKey: group,
    predicate: (query) => !isListPageKey(query.queryKey) || listDependsOnChange(String(query.queryKey[3] ?? '')),
  });
}
