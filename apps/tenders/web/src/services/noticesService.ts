import type {
  DeferredTotal,
  FavoriteView,
  InteractiveNoticeSearchResult,
  NoticeDetail,
  NoticeDetailList,
  NoticeFile,
  NoticeInterests,
  NoticeItem,
  NoticeSearchResult,
  ListPart,
  TrackingHistoryEntry,
  TrackingStatus,
  NoticeListItem,
  TrackingInput,
  TrackingView,
} from '../types';
import { tendersListRequest, tendersRequest, tendersSummaryRequest } from './tendersApi';
import { withListRead } from '../utils/infiniteList';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';

// Editais: busca, detalhe, arquivos do PNCP, acompanhamento, histórico
// e favoritos.

/** `apiQuery`: parâmetros da API já montados (utils/searchFilters → `toApiQuery`). */
export function fetchNotices(apiQuery: string, signal?: AbortSignal): Promise<NoticeSearchResult>;
export function fetchNotices(apiQuery: string, signal: AbortSignal, read: ListPart): Promise<DeferredTotal<NoticeSearchResult>>;
export function fetchNotices(apiQuery: string, signal?: AbortSignal, read?: ListPart): Promise<DeferredTotal<NoticeSearchResult>> {
  const query = withListRead(apiQuery, read);
  return tendersListRequest<DeferredTotal<NoticeSearchResult>>('/notices', query, signal);
}

export function fetchInteractiveNotices(apiQuery: string, signal: AbortSignal, read: ListPart) {
  return tendersListRequest<DeferredTotal<InteractiveNoticeSearchResult>>('/notices', withListRead(apiQuery, read), signal, 15_000);
}

export function resolvePncpNotice(control: string, sphere: CatalogSphere, signal: AbortSignal) {
  return tendersRequest<{ id: number }>(`/notices/pncp/resolve?${queryWithCatalogSphere('', sphere)}`, {
    method: 'POST', signal, body: JSON.stringify({ control }),
  });
}

interface TrackingBoardColumn {
  status: TrackingStatus;
  items: NoticeListItem[];
  total: number;
}

export function fetchTrackingBoard(sphere: CatalogSphere, byDeadline: boolean, signal: AbortSignal) {
  const query = queryWithCatalogSphere(byDeadline ? 'due=7' : '', sphere);
  return tendersSummaryRequest<TrackingBoardColumn[]>(`/notices/tracking-board?${query}`, signal, 10_000);
}

export function fetchNotice(id: number): Promise<NoticeDetail> {
  return tendersRequest<NoticeDetail>(`/notices/${id}`);
}

export function fetchNoticeInterests(signal: AbortSignal): Promise<NoticeInterests> {
  return tendersRequest<NoticeInterests>('/notices/interests', { signal });
}

export function changeNoticeInterests(operation: 'add' | 'remove', terms: string[]): Promise<NoticeInterests> {
  return tendersRequest<NoticeInterests>('/notices/interests', { method: 'PATCH', body: JSON.stringify({ operation, terms }) });
}

export function fetchNoticeFiles(id: number): Promise<NoticeDetailList<NoticeFile>> {
  return tendersRequest<NoticeDetailList<NoticeFile>>(`/notices/${id}/files`);
}

export function fetchProposalNoticeItems(id: number, signal?: AbortSignal) {
  return tendersSummaryRequest<NoticeDetailList<NoticeItem>>('/notices/' + id + '/items', signal);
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
