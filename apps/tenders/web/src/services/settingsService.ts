import type {
  CollectionRun,
  CollectionStatus,
  CompanyChange,
  CompanyUpdate,
  OwnerProfileChange,
  OwnerProfileUpdate,
  PendingProfileEmail,
  Paginated,
  TeamChange,
  TeamMember,
  TeamMemberChange,
} from '../types';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';
import { getToken, renewSessionToken } from './session';

// Configurações do módulo: usuários, perfil do titular e da empresa (só o titular) e coleta (titular ou admin).

export function fetchTeam(): Promise<TeamMember[]> {
  return tendersRequest<TeamMember[]>('/team/directory');
}

export function setTeamMemberAccess(userId: number, hasAccess: boolean): Promise<TeamChange> {
  return tendersRequest<TeamChange>(`/team/${userId}`, { method: 'PUT', body: JSON.stringify({ hasAccess }) });
}

/** `image` é o data URL do recorte (AvatarUploadDialog). */
export function uploadTeamUserPhoto(userId: number, image: string): Promise<TeamMemberChange> {
  return tendersRequest<TeamMemberChange>(`/team/${userId}/photo`, { method: 'PUT', body: JSON.stringify({ image }) });
}

export function removeTeamUserPhoto(userId: number): Promise<TeamMemberChange> {
  return tendersRequest<TeamMemberChange>(`/team/${userId}/photo`, { method: 'DELETE' });
}

export function fetchOwnerProfile(): Promise<OwnerProfileChange> {
  return tendersRequest<OwnerProfileChange>('/profile');
}

export async function updateOwnerProfile(changes: OwnerProfileUpdate): Promise<OwnerProfileChange> {
  const previousToken = getToken();
  const { profile, token } = await tendersRequest<OwnerProfileChange & { token?: string }>('/profile', {
    method: 'PATCH', body: JSON.stringify(changes),
  });
  if (changes.newPassword && !token) {
    throw new Error('Não foi possível confirmar a troca de senha. Tente novamente em instantes.');
  }
  if (previousToken && token) renewSessionToken(previousToken, token);
  return { profile };
}

export function fetchPendingProfileEmail(): Promise<{ pending: PendingProfileEmail | null }> {
  return tendersRequest('/profile/email');
}

export function requestProfileEmail(email: string, currentPassword: string): Promise<{ pending: PendingProfileEmail }> {
  return tendersRequest('/profile/email', { method: 'POST', body: JSON.stringify({ email, currentPassword }) });
}

export async function confirmProfileEmail(requestId: string, code: string): Promise<OwnerProfileChange> {
  const previousToken = getToken();
  const { profile, token } = await tendersRequest<OwnerProfileChange & { token: string }>('/profile/email/confirm', {
    method: 'POST', body: JSON.stringify({ requestId, code }),
  });
  if (previousToken && token) renewSessionToken(previousToken, token);
  return { profile };
}

export function uploadOwnerPhoto(image: string): Promise<OwnerProfileChange> {
  return tendersRequest<OwnerProfileChange>('/profile/photo', { method: 'PUT', body: JSON.stringify({ image }) });
}

export function removeOwnerPhoto(): Promise<OwnerProfileChange> {
  return tendersRequest<OwnerProfileChange>('/profile/photo', { method: 'DELETE' });
}

export function fetchCompany(): Promise<CompanyChange> {
  return tendersRequest<CompanyChange>('/company');
}

export function updateCompany(changes: CompanyUpdate): Promise<CompanyChange> {
  return tendersRequest<CompanyChange>('/company', { method: 'PATCH', body: JSON.stringify(changes) });
}

export interface CompanyLogo {
  available: boolean;
  url: string | null;
}

export type CompanyLookupGroup = 'identity' | 'address' | 'contact';
export interface CompanyLookupSelection {
  revision: string;
  groups: CompanyLookupGroup[];
}

export function previewCompany(): Promise<CompanyChange & { revision: string }> {
  return tendersRequest<CompanyChange & { revision: string }>('/company/lookup/preview', { method: 'POST' });
}

export function lookupCompany(selection: CompanyLookupSelection): Promise<CompanyChange> {
  return tendersRequest<CompanyChange>('/company/lookup', { method: 'POST', body: JSON.stringify(selection) });
}

export function fetchCompanyLogo(): Promise<CompanyLogo> {
  return tendersRequest<CompanyLogo>('/company/logo');
}

export function updateCompanyLogo(image: string | null): Promise<CompanyLogo> {
  return tendersRequest<CompanyLogo>('/company/logo', image === null ? { method: 'DELETE' } : {
    method: 'PUT', body: JSON.stringify({ image }),
  });
}

export function fetchCollectionStatus(): Promise<CollectionStatus> {
  return tendersRequest<CollectionStatus>('/collection/status');
}

interface CollectionAlert {
  runId: number | null;
  dailyDelay?: { scheduledAt: string };
  /** Avisos do supervisor da fila de coleta (tarefas travadas, fontes pausadas, PNCP atrasado). */
  queue?: string[];
}

export function fetchCollectionAlert(): Promise<CollectionAlert | null> {
  return tendersRequest<CollectionAlert | null>('/collection/alert');
}

export function fetchCollectionRuns(page: number, perPage: number, signal?: AbortSignal): Promise<Paginated<CollectionRun>> {
  return tendersSummaryRequest<Paginated<CollectionRun>>(`/collection/runs?page=${page}&perPage=${perPage}`, signal);
}
