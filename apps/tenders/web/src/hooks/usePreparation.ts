import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PreparationView } from '../../../api/src/services/preparations';
import type { RequirementCommand } from '../components/documents/requirementRows';
import { tendersQueryKeys } from '../services/queryKeys';
import { tendersRequest } from '../services/tendersApi';
import type { TendersApiError } from '../services/tendersApiError';

const preparationPath = (noticeId: number) => '/preparations/' + noticeId;
export const preparationKey = (account: number, noticeId: number | undefined) => ['preparations', account, noticeId] as const;

/** O de/para do edital escolhido em Documentos: o que ele exige e o que a empresa tem. */
export function usePreparation(account: number, noticeId: number | undefined) {
  return useQuery<PreparationView, TendersApiError>({
    queryKey: preparationKey(account, noticeId),
    enabled: noticeId !== undefined,
    queryFn: () => tendersRequest<PreparationView>(preparationPath(noticeId!)),
    retry: false,
    refetchOnMount: 'always',
  });
}

/**
 * Muda o de/para. Vai um pedido por vez, sempre sobre a lista que o anterior deixou: dois cliques seguidos não se atropelam.
 * `onError` vale para todos eles, inclusive os que ainda estavam na fila.
 */
export function useChangePreparation(account: number, noticeId: number, onError?: (error: TendersApiError) => void) {
  const client = useQueryClient();
  const queryKey = preparationKey(account, noticeId);
  return useMutation<PreparationView, TendersApiError, RequirementCommand>({
    mutationKey: queryKey,
    scope: { id: queryKey.join(':') },
    mutationFn: (command) => tendersRequest<PreparationView>(preparationPath(noticeId), {
      method: 'POST',
      body: JSON.stringify({ ...command, revision: client.getQueryData<PreparationView>(queryKey)?.revision ?? 0 }),
    }),
    onSuccess: async (data, command) => {
      // Uma leitura que começou antes desta mudança não pode chegar depois e desfazê-la na tela.
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
      if (command.action === 'sign') void client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
    },
    onError: (error) => {
      onError?.(error);
      return client.invalidateQueries({ queryKey });
    },
  });
}

/** As mudanças que ainda não voltaram do servidor. */
export function usePendingChanges(account: number, noticeId: number): RequirementCommand[] {
  return useMutationState({
    filters: { mutationKey: preparationKey(account, noticeId), status: 'pending' },
    select: ({ state }) => state.variables as RequirementCommand,
  });
}
