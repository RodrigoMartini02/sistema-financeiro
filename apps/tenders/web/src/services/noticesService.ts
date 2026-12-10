import type {
  DeferredTotal,
  FavoriteView,
  NoticeDetail,
  NoticeDetailList,
  NoticeFile,
  NoticeInterests,
  NoticeItem,
  NoticeSearchResult,
  ListPart,
  TrackingHistoryEntry,
  TrackingInput,
  TrackingView,
} from '../types';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';
import { withListRead } from '../utils/infiniteList';

// Editais: busca, detalhe, itens e arquivos do PNCP, acompanhamento, histórico
// e favoritos.

/** `apiQuery`: parâmetros da API já montados (utils/searchFilters → `toApiQuery`). */
export function fetchNotices(apiQuery: string, signal?: AbortSignal): Promise<NoticeSearchResult>;
export function fetchNotices(apiQuery: string, signal: AbortSignal, read: ListPart): Promise<DeferredTotal<NoticeSearchResult>>;
export function fetchNotices(apiQuery: string, signal?: AbortSignal, read?: ListPart): Promise<DeferredTotal<NoticeSearchResult>> {
  const query = withListRead(apiQuery, read);
  return tendersSummaryRequest<DeferredTotal<NoticeSearchResult>>(query ? `/notices?${query}` : '/notices', signal);
}

export function fetchNotice(id: number): Promise<NoticeDetail> {
  return tendersRequest<NoticeDetail>(`/notices/${id}`);
}

export function fetchNoticeInterests(signal?: AbortSignal): Promise<NoticeInterests> {
  return tendersSummaryRequest<NoticeInterests>('/notices/interests', signal);
}

export function changeNoticeInterests(change: { operation: 'add' | 'remove'; terms: string[] }): Promise<NoticeInterests> {
  return tendersRequest<NoticeInterests>('/notices/interests', { method: 'PATCH', body: JSON.stringify(change) });
}

export function fetchNoticeItems(id: number): Promise<NoticeDetailList<NoticeItem>> {
  return tendersRequest<NoticeDetailList<NoticeItem>>(`/notices/${id}/items`);
}

export function fetchNoticeFiles(id: number): Promise<NoticeDetailList<NoticeFile>> {
  return tendersRequest<NoticeDetailList<NoticeFile>>(`/notices/${id}/files`);
}

/** Grava status e observação; a observação ausente apaga a gravada (a API troca as duas). */
export function saveTracking(id: number, input: TrackingInput): Promise<TrackingView> {
  return tendersRequest<TrackingView>(`/notices/${id}/tracking`, { method: 'PUT', body: JSON.stringify(input) });
}

export function moveTracking(id: number, status: TrackingInput['status']): Promise<TrackingView> {
  return tendersRequest<TrackingView>(`/notices/${id}/tracking`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export function saveTrackingNote(id: number, note: string): Promise<TrackingView> {
  return tendersRequest<TrackingView>(`/notices/${id}/tracking/note`, { method: 'PATCH', body: JSON.stringify({ note }) });
}

export function removeTracking(id: number): Promise<{ noticeId: number }> {
  return tendersRequest<{ noticeId: number }>(`/notices/${id}/tracking`, { method: 'DELETE' });
}

export function fetchTrackingHistory(id: number): Promise<TrackingHistoryEntry[]> {
  return tendersRequest<TrackingHistoryEntry[]>(`/notices/${id}/history`);
}

/** Favorita para a pessoa logada; favoritar de novo não muda nada. */
export function addFavorite(id: number): Promise<FavoriteView> {
  return tendersRequest<FavoriteView>(`/notices/${id}/favorite`, { method: 'PUT' });
}

export function removeFavorite(id: number): Promise<FavoriteView> {
  return tendersRequest<FavoriteView>(`/notices/${id}/favorite`, { method: 'DELETE' });
}
