import { useEffect } from 'react';
import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { isContractStoreUpdating, type TendersApiError } from '../services/tendersApiError';
import { withPaging, type ApiPaging } from '../utils/infiniteList';
import { MAX_LIST_PAGE, readListPaging, setListPaging } from '../utils/listPaging';

export function useSearchListPage<Page extends { totalPages: number }>(
  apiQuery: string,
  queryKey: (query: string) => QueryKey,
  fetchPage: (query: string, signal: AbortSignal) => Promise<Page>,
  enabled = true,
) {
  const [params, setParams] = useSearchParams();
  const { page, perPage } = readListPaging(params);
  const query = withPaging(apiQuery, { page, perPage });
  const result = useQuery<Page, TendersApiError>({
    queryKey: queryKey(query),
    queryFn: ({ signal }) => fetchPage(query, signal),
    enabled,
    refetchInterval: (current) => isContractStoreUpdating(current.state.error) ? 15_000 : false,
  });

  const lastPage = result.data === undefined ? page : Math.min(MAX_LIST_PAGE, Math.max(1, result.data.totalPages));
  useEffect(() => {
    if (page <= lastPage || !enabled) return;
    const next = new URLSearchParams(params);
    setListPaging(next, { page: lastPage, perPage });
    setParams(next, { replace: true });
  }, [enabled, page, lastPage, perPage, params, setParams]);

  function changePaging(nextPaging: ApiPaging): void {
    const next = new URLSearchParams(params);
    setListPaging(next, nextPaging);
    setParams(next);
  }

  return { result, page, perPage, lastPage, changePaging };
}
