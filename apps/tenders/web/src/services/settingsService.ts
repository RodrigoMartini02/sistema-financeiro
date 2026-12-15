import type {
  CollectionRun,
  CollectionStatus,
  CompanyChange,
  CompanyUpdate,
  NewTeamUser,
  OwnerProfileChange,
  OwnerProfileUpdate,
  Paginated,
  TeamChange,
  TeamMember,
  TeamMemberChange,
  TeamUserUpdate,
} from '../types';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';
import { getToken, renewSessionToken } from './session';

// Configurações do módulo: usuários, perfil do titular e da empresa (só o titular) e coleta (titular ou admin).

export function fetchTeam(): Promise<TeamMember[]> {
  return tendersRequest<TeamMember[]>('/team');
}

export function setTeamMemberAccess(userId: number, hasAccess: boolean): Promise<TeamChange> {
  return tendersRequest<TeamChange>(`/team/${userId}`, { method: 'PUT', body: JSON.stringify({ hasAccess }) });
}

/** Usuário novo do módulo, já com acesso. */
export function createTeamUser(user: NewTeamUser): Promise<TeamChange> {
  return tendersRequest<TeamChange>('/team', { method: 'POST', body: JSON.stringify(user) });
}

export function updateTeamUser(userId: number, changes: TeamUserUpdate): Promise<TeamMemberChange> {
  return tendersRequest<TeamMemberChange>(`/team/${userId}`, { method: 'PATCH', body: JSON.stringify(changes) });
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

export function updateOwnerProfile(changes: OwnerProfileUpdate): Promise<OwnerProfileChange> {
  return tendersRequest<OwnerProfileChange>('/profile', { method: 'PATCH', body: JSON.stringify(changes) });
}

export async function changeOwnerPassword(changes: {
  currentPassword: string;
  newPassword: string;
  confirmation: string;
}): Promise<void> {
  const previousToken = getToken();
  const { token } = await tendersRequest<{ token: string }>('/profile/password', {
    method: 'PUT', body: JSON.stringify(changes),
  });
  if (previousToken) renewSessionToken(previousToken, token);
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
}

export function fetchCollectionAlert(): Promise<CollectionAlert | null> {
  return tendersRequest<CollectionAlert | null>('/collection/alert');
}

export function fetchCollectionRuns(page: number, perPage: number, signal?: AbortSignal): Promise<Paginated<CollectionRun>> {
  return tendersSummaryRequest<Paginated<CollectionRun>>(`/collection/runs?page=${page}&perPage=${perPage}`, signal);
}
