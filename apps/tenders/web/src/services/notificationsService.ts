import type { Paginated, TenderNotification } from '../types';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

// Notificações da pessoa logada, na conta (o contador do sino fica em useUnreadNotificationsCount).

/** `apiQuery`: parâmetros já montados (utils/notifications → `NOTIFICATION_PANEL_QUERY`). */
export function fetchNotifications(apiQuery: string, signal?: AbortSignal): Promise<Paginated<TenderNotification>> {
  return tendersSummaryRequest<Paginated<TenderNotification>>(`/notifications?${apiQuery}`, signal);
}

export function fetchNotificationGroup(id: number) {
  return tendersRequest<TenderNotification[]>(`/notifications/${id}/group`);
}

export function markNotificationRead(id: number, grouped = false): Promise<{ id: number }> {
  return tendersRequest<{ id: number }>(`/notifications/${id}/read${grouped ? '?grouped=true' : ''}`, { method: 'PATCH' });
}

export const NOTIFICATION_CATEGORY_LABELS = {
  notices: 'Editais', competitors: 'Concorrentes', deadlines: 'Prazos', documents: 'Documentos',
} as const;
export type NotificationCategory = keyof typeof NOTIFICATION_CATEGORY_LABELS;
export interface NotificationPreference {
  category: NotificationCategory;
  bell: boolean;
  email: boolean;
  digest: boolean;
}

export function fetchNotificationPreferences() {
  return tendersRequest<NotificationPreference[]>('/notifications/preferences');
}

export function saveNotificationPreference(preference: NotificationPreference) {
  return tendersRequest<NotificationPreference>('/notifications/preferences', { method: 'PUT', body: JSON.stringify(preference) });
}

export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return tendersRequest<{ updated: number }>('/notifications/mark-all-read', { method: 'POST' });
}
