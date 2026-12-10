import { useEffect, useRef } from 'react';
import { skipToken, useQuery, type QueryKey } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import { useSearchParams } from 'react-router-dom';
import { selectedTenderAccount } from '../services/session';
import { isContractStoreUpdating, isTransientTenderReadError, tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import type { ListPart, NoticeInterests } from '../types';
import { withPaging, type ApiPaging } from '../utils/infiniteList';
import { MAX_LIST_PAGE, readListPaging, setListPaging } from '../utils/listPaging';

function unpagedQuery(query: string): string {
  const params = new URLSearchParams(query);
  params.delete('page');
  params.sort();
  return params.toString();
}

export function useSearchListPage<Page extends { page: number; items: unknown[]; total?: number; hasNext?: boolean; interests?: NoticeInterests }>(
  apiQuery: string,
  queryKey: (query: string) => QueryKey,
  fetchPage: (query: string, signal: AbortSignal, read: ListPart) => Promise<Page>,
  enabled = true,
) {
  const [params, setParams] = useSearchParams();
  const { page: requestedPage, perPage } = readListPaging(params);
  const query = withPaging(apiQuery, { page: requestedPage, perPage });
  const account = selectedTenderAccount();
  const usesInterests = new URLSearchParams(apiQuery).get('myInterests') === 'true';
  const { data: savedInterests } = useQuery<NoticeInterests>({
    queryKey: tendersQueryKeys.noticeInterests(account),
    queryFn: skipToken,
  });
  const revision = usesInterests ? savedInterests?.updatedAt : undefined;
  const key = queryKey(query);
  const searchKey = unpagedQuery(query);
  const context = JSON.stringify([key[1], account, revision, searchKey]);
  const lastResult = useRef<{ context: string; data: Page } | undefined>(undefined);
  const result = useQuery<Page, TendersApiError>({
    queryKey: [...key, account, revision],
    queryFn: ({ signal }) => fetchPage(query, signal, 'page'),
    enabled,
    ...tenderForegroundRetry,
    staleTime: 30_000,
    placeholderData: (previous, previousQuery) => {
      const previousKey = previousQuery?.queryKey;
      const previousSearch = previousKey?.[3];
      if (previousKey?.[1] !== key[1] || previousKey?.[4] !== account || previousKey?.[5] !== revision || typeof previousSearch !== 'string') return undefined;
      return unpagedQuery(previousSearch) === searchKey ? previous : undefined;
    },
    refetchInterval: (current) => isContractStoreUpdating(current.state.error) ? 15_000 : false,
  });

  useEffect(() => {
    if (lastResult.current?.context !== context || (result.isError && !isTransientTenderReadError(result.error))) {
      lastResult.current = undefined;
    }
    if (enabled && result.isSuccess && !result.isPlaceholderData) {
      lastResult.current = { context, data: result.data };
    }
  }, [context, enabled, result.data, result.error, result.isError, result.isPlaceholderData, result.isSuccess]);

  const transient = isTransientTenderReadError(result.error);
  const retained = transient && lastResult.current?.context === context ? lastResult.current.data : undefined;
  const data = enabled && (!result.isError || transient) ? result.data ?? retained : undefined;
  const page = data?.page ?? requestedPage;
  const hasNext = page < MAX_LIST_PAGE && (data?.hasNext ?? (data?.total !== undefined && data.total > page * perPage));

  function changePaging(nextPaging: ApiPaging): void {
    const next = new URLSearchParams(params);
    setListPaging(next, nextPaging);
    setParams(next);
  }

  const interests = usesInterests ? data?.interests ?? savedInterests : undefined;
  return { result, data, showingLastResult: transient && data !== undefined, interests, page, perPage, hasNext, changePaging };
}
