import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useLocation, useSearchParams, type NavigateOptions } from 'react-router-dom';
import { getUser } from '../services/session';
import { useTenderAccountKey } from './useTenderAccess';
import { isContractStoreUpdating, isTransientTenderReadError, tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import type { ListPart } from '../types';
import { withPaging, type ApiPaging } from '../utils/infiniteList';
import { listSearchContext, MAX_LIST_PAGE, readListPaging, reuseCompleteFirstPage, setListPaging } from '../utils/listPaging';

export function useSearchListPage<Page extends ApiPaging & { items: unknown[]; total?: number; totalPages?: number; hasNext?: boolean }>(
  apiQuery: string,
  queryKey: (query: string) => QueryKey,
  fetchPage: (query: string, signal: AbortSignal, read: ListPart) => Promise<Page>,
  enabled = true,
) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const queryClient = useQueryClient();
  const { page: requestedPage, perPage } = readListPaging(params);
  const query = withPaging(apiQuery, { page: requestedPage, perPage });
  const account = useTenderAccountKey();
  const userId = getUser()?.id ?? null;
  const key = queryKey(query);
  const searchKey = listSearchContext(query);
  const context = JSON.stringify([key[1], account, userId, searchKey]);
  const lastResult = useRef<{ context: string; data: Page } | undefined>(undefined);
  const result = useQuery<Page, TendersApiError>({
    queryKey: [...key, account, userId],
    queryFn: ({ signal }) => fetchPage(query, signal, 'page'),
    enabled,
    ...(new URLSearchParams(query).has('source') ? { retry: false } : tenderForegroundRetry),
    staleTime: 30_000,
    refetchOnMount: 'always',
    placeholderData: (previous, previousQuery) => {
      const previousKey = previousQuery?.queryKey;
      const previousSearch = previousKey?.[3];
      if (previousKey?.[1] !== key[1] || previousKey?.[4] !== account || previousKey?.[5] !== userId ||
        typeof previousSearch !== 'string') return undefined;
      return listSearchContext(previousSearch) === searchKey ? previous : undefined;
    },
    refetchInterval: (current) => isContractStoreUpdating(current.state.error) ? 15_000 : false,
  });

  useEffect(() => {
    if (!enabled || lastResult.current?.context !== context || (result.isError && !isTransientTenderReadError(result.error))) {
      lastResult.current = undefined;
    }
    if (enabled && result.isSuccess && !result.isPlaceholderData) {
      lastResult.current = { context, data: result.data };
    }
  }, [context, enabled, result.data, result.error, result.isError, result.isPlaceholderData, result.isSuccess]);

  useEffect(() => {
    if (!enabled || !result.isSuccess || result.isPlaceholderData || requestedPage <= 1 || result.data.items.length > 0) return;
    const next = new URLSearchParams(params);
    const lastPage = result.data.totalPages ?? 1;
    setListPaging(next, { page: Math.max(1, Math.min(lastPage, requestedPage - 1)), perPage });
    setParams(next, { replace: true, state });
  }, [enabled, params, perPage, requestedPage, result.data, result.isPlaceholderData, result.isSuccess, setParams, state]);

  const transient = isTransientTenderReadError(result.error);
  const retained = transient && lastResult.current?.context === context ? lastResult.current.data : undefined;
  const data = enabled && (!result.isError || transient) ? result.data ?? retained : undefined;
  const page = data?.page ?? requestedPage;
  const hasNext = page < MAX_LIST_PAGE && (data?.hasNext ?? (data?.total !== undefined && data.total > page * data.perPage));
  const waitingForPage = data !== undefined && (data.page !== requestedPage || data.perPage !== perPage);

  function changePaging(nextPaging: ApiPaging, options?: NavigateOptions): void {
    if (enabled && result.isSuccess && !result.isPlaceholderData) {
      const complete = reuseCompleteFirstPage(result.data, nextPaging);
      const nextKey = [...queryKey(withPaging(apiQuery, nextPaging)), account, userId];
      const nextState = queryClient.getQueryState(nextKey);
      if (complete && nextState?.data === undefined && !nextState?.isInvalidated && nextState?.status !== 'error') {
        queryClient.setQueryData(nextKey, complete, { updatedAt: result.dataUpdatedAt });
      }
    }
    const next = new URLSearchParams(params);
    setListPaging(next, nextPaging);
    setParams(next, options);
  }

  return { result, data, showingLastResult: transient && data !== undefined, page, perPage, hasNext, waitingForPage, changePaging };
}
