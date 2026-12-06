import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invalidateGroupExceptLists, listDependsOnTracking, patchCachedNotice } from '../services/listCache';
import { moveTracking, removeTracking, saveTracking, saveTrackingNote } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { TendersApiError } from '../services/tendersApiError';
import type { NoticeTracking, TrackingStatus, TrackingView } from '../types';

// Acompanhamento do edital na conta. Depois de mudar: o edital muda nas listas
// em cache sem reler todas as páginas; edital, histórico, quadro e painel do
// Dashboard são recarregados.

function useAfterTrackingChange() {
  const queryClient = useQueryClient();
  return (noticeId: number, tracking: NoticeTracking | null) => {
    patchCachedNotice(queryClient, noticeId, (notice) => ({ ...notice, tracking }));
    return Promise.all([
      invalidateGroupExceptLists(queryClient, tendersQueryKeys.notices, listDependsOnTracking),
      queryClient.invalidateQueries({ queryKey: tendersQueryKeys.dashboard }),
    ]);
  };
}

export interface SaveTrackingVariables {
  noticeId: number;
  status: TrackingStatus;
  /** Sem observação (undefined): mantém a gravada. */
  note?: string | null;
}

export function useSaveTracking() {
  const afterChange = useAfterTrackingChange();
  return useMutation<TrackingView, TendersApiError, SaveTrackingVariables>({
    mutationFn: ({ noticeId, status, note }) =>
      note === undefined ? moveTracking(noticeId, status) : saveTracking(noticeId, { status, note }),
    onSuccess: (view, { noticeId }) => afterChange(noticeId, { status: view.status, updatedAt: view.updatedAt }),
  });
}

export function useRemoveTracking() {
  const afterChange = useAfterTrackingChange();
  return useMutation<{ noticeId: number }, TendersApiError, number>({
    mutationFn: removeTracking,
    onSuccess: (_result, noticeId) => afterChange(noticeId, null),
  });
}

export function useSaveTrackingNote() {
  const afterChange = useAfterTrackingChange();
  return useMutation<TrackingView, TendersApiError, { noticeId: number; note: string }>({
    mutationFn: ({ noticeId, note }) => saveTrackingNote(noticeId, note),
    onSuccess: (view, { noticeId }) => afterChange(noticeId, { status: view.status, updatedAt: view.updatedAt }),
  });
}
