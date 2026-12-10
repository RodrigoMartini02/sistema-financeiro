import { useQuery } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import { tendersRequest } from '../services/tendersApi';

const POLL_INTERVAL_MS = 60 * 1000;

/** Atualiza a contagem enquanto o painel de notificações está aberto. */
export function useUnreadNotificationsCount(enabled: boolean) {
  return useQuery({
    queryKey: tendersQueryKeys.unreadNotificationsCount,
    queryFn: ({ signal }) => tendersRequest<{ unread: number }>('/notifications/count', { signal }),
    select: (data) => data.unread,
    enabled,
    refetchInterval: enabled ? POLL_INTERVAL_MS : false,
    refetchOnWindowFocus: true,
  });
}
