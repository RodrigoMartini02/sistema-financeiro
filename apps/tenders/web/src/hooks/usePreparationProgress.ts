import { useQuery } from '@tanstack/react-query';
import { tendersSummaryRequest } from '../services/tendersApi';
import { tenderForegroundRetry } from '../services/tendersApiError';
import { useTenderAccess } from './useTenderAccess';
import { preparationLabel, type PreparationProgress } from '../utils/trackingBoard';

export function usePreparationProgress(notices: number[]) {
  const account = useTenderAccess(true);
  const ids = notices.slice().sort((a, b) => a - b);
  const query = useQuery({
    queryKey: ['preparations', account.data?.account.id, 'board', ids],
    enabled: !!ids.length && !!account.data,
    refetchOnMount: 'always',
    networkMode: 'always',
    ...tenderForegroundRetry,
    queryFn: async ({ signal }) => {
      const results = new Map<number, PreparationProgress>();
      for (let i = 0; i < ids.length; i += 200) {
        const path = '/preparations?ids=' + ids.slice(i, i + 200).join(',');
        const batch = await tendersSummaryRequest<PreparationProgress[]>(path, signal);
        for (const item of batch) results.set(item.id, item);
      }
      return results;
    },
  });
  return (id: number) => preparationLabel(query.status, query.data?.get(id));
}
