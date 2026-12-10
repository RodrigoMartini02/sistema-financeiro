import { useEffect } from 'react';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { selectedTenderAccount } from '../services/session';
import { isContractStoreUpdating, tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import { withPaging, type ApiPaging } from '../utils/infiniteList';
import { MAX_LIST_PAGE, readListPaging, setListPaging } from '../utils/listPaging';

function unpagedQuery(query: string): string {
  const params = new URLSearchParams(query);
  params.delete('page');
  params.sort();
  return params.toString();
}

export function useSearchListPage<Page extends { page: number; totalPages: number }>(
  apiQuery: string,
  queryKey: (query: string) => QueryKey,
  fetchPage: (query: string, signal: AbortSignal) => Promise<Page>,
  enabled = true,
) {
  const [params, setParams] = useSearchParams();
  const { page: requestedPage, perPage } = readListPaging(params);
  const query = withPaging(apiQuery, { page: requestedPage, perPage });
  const account = selectedTenderAccount();
  const key = queryKey(query);
  const result = useQuery<Page, TendersApiError>({
    queryKey: [...key, account],
    queryFn: ({ signal }) => fetchPage(query, signal),
    enabled,
    ...tenderForegroundRetry,
    staleTime: 30_000,
    placeholderData: (previous, previousQuery) => {
      const previousKey = previousQuery?.queryKey;
      const previousSearch = previousKey?.[3];
      if (previousKey?.[1] !== key[1] || previousKey?.[4] !== account || typeof previousSearch !== 'string') return undefined;
      return unpagedQuery(previousSearch) === unpagedQuery(query) ? previous : undefined;
    },
    refetchInterval: (current) => isContractStoreUpdating(current.state.error) ? 15_000 : false,
  });

  const page = result.data?.page ?? requestedPage;
  const lastPage = result.data && Math.min(MAX_LIST_PAGE, Math.max(1, result.data.totalPages));
  useEffect(() => {
    if (!enabled || result.isPlaceholderData || lastPage === undefined || requestedPage <= lastPage) return;
    const next = new URLSearchParams(params);
    setListPaging(next, { page: lastPage, perPage });
    setParams(next, { replace: true });
  }, [enabled, result.isPlaceholderData, requestedPage, lastPage, perPage, params, setParams]);

  function changePaging(nextPaging: ApiPaging): void {
    const next = new URLSearchParams(params);
    setListPaging(next, nextPaging);
    setParams(next);
  }

  return { result, page, perPage, lastPage, changePaging };
}
