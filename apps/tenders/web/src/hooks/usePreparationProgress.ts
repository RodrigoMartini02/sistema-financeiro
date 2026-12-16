import { useQuery } from '@tanstack/react-query';
import { tendersRequest } from '../services/tendersApi';
import { useTenderAccess } from './useTenderAccess';

export type Progress = { id: number; total: number; done: number; ready: boolean };
export function usePreparationProgress(notices: number[]) {
  const account = useTenderAccess(true);
  const ids = notices.slice().sort((a, b) => a - b);
  return useQuery({
    queryKey: ['preparations', account.data?.account.id, 'board', ids],
    enabled: !!ids.length && !!account.data,
    refetchOnMount: 'always',
    queryFn: async () => {
      const results: Progress[] = [];
      for (let i = 0; i < ids.length; i += 200)
        results.push(...(await tendersRequest<Progress[]>('/preparations?ids=' + ids.slice(i, i + 200).join(','))));
      return results;
    },
  });
}
export const preparationLabel = (progress?: Progress) =>
  progress?.ready ? 'Ver preparação' : progress ? 'Continuar preparação' : 'Preparar licitação';
