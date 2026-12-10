import { useEffect } from 'react';
import { skipToken, useQuery, type QueryKey } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import { useSearchParams } from 'react-router-dom';
import { selectedTenderAccount } from '../services/session';
import { isContractStoreUpdating, tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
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
  const totalParams = new URLSearchParams(apiQuery);
  const usesInterests = totalParams.get('myInterests') === 'true';
  const { data: savedInterests } = useQuery<NoticeInterests>({
    queryKey: tendersQueryKeys.noticeInterests(account),
    queryFn: skipToken,
  });
  const revision = usesInterests ? savedInterests?.updatedAt : undefined;
  const key = queryKey(query);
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
      return unpagedQuery(previousSearch) === unpagedQuery(query) ? previous : undefined;
    },
    refetchInterval: (current) => isContractStoreUpdating(current.state.error) ? 15_000 : false,
  });

  totalParams.delete('page');
  totalParams.delete('perPage');
  totalParams.delete('sort');
  totalParams.sort();
  const totalQuery = totalParams.toString();
  const count = useQuery({
    queryKey: [...key.slice(0, 2), 'list-total', totalQuery, account, result.data?.interests?.updatedAt],
    queryFn: ({ signal }) => fetchPage(totalQuery, signal, 'total'),
    enabled: enabled && result.isSuccess && !result.isPlaceholderData && result.data.total === undefined,
    staleTime: 2 * 60_000,
    retry: false,
  });

  const page = result.data?.page ?? requestedPage;
  const total = result.data?.total ?? (result.data?.interests?.updatedAt === count.data?.interests?.updatedAt ? count.data?.total : undefined);
  const lastPage = total === undefined ? undefined : Math.min(MAX_LIST_PAGE, Math.max(1, Math.ceil(total / perPage)));
  const hasNext = page < MAX_LIST_PAGE && (result.data?.hasNext ?? (lastPage !== undefined && page < lastPage));
  useEffect(() => {
    if (!enabled || !result.data || result.data.items.length > 0 || result.isPlaceholderData || lastPage === undefined || requestedPage <= lastPage) return;
    const next = new URLSearchParams(params);
    setListPaging(next, { page: lastPage, perPage });
    setParams(next, { replace: true });
  }, [enabled, result.data, result.isPlaceholderData, requestedPage, lastPage, perPage, params, setParams]);

  function changePaging(nextPaging: ApiPaging): void {
    const next = new URLSearchParams(params);
    setListPaging(next, nextPaging);
    setParams(next);
  }

  const interests = usesInterests ? result.data?.interests ?? savedInterests : undefined;
  return { result, interests, page, perPage, total, lastPage, hasNext, changePaging };
}
