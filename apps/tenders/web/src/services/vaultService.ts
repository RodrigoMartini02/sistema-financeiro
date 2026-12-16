import type { PartnerImportItem, CompanyRegistry } from '../../../api/src/domains';
import type {
  NewVaultDocument,
  NewVaultPerson,
  OwnerProfile,
  VaultDocument,
  VaultDocumentChanges,
  VaultDocumentList,
  VaultPerson,
  VaultPersonChanges,
  VaultPersonList,
} from '../types';
import { fetchTenderDownload, tendersRequest } from './tendersApi';
import { getToken, renewSessionToken } from './session';

// O cofre usa a conta autenticada. O arquivo enviado como data URL fica no R2 com acesso controlado pela API.

export function fetchVaultDocuments(): Promise<VaultDocumentList> {
  return tendersRequest<VaultDocumentList>('/vault/documents');
}

export async function createVaultDocument(body: NewVaultDocument): Promise<VaultDocument> {
  const data = await tendersRequest<{ document: VaultDocument }>('/vault/documents', { method: 'POST', body: JSON.stringify(body) });
  return data.document;
}

/** Campo ausente mantém e vazio limpa; o arquivo só vai quando troca. */
export async function updateVaultDocument(id: number, changes: VaultDocumentChanges): Promise<VaultDocument> {
  const data = await tendersRequest<{ document: VaultDocument }>(`/vault/documents/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
  return data.document;
}

export async function updateDeclarationSignature(id: number, signed: boolean): Promise<VaultDocument> {
  const data = await tendersRequest<{ document: VaultDocument }>('/vault/documents/' + id + '/signature', {
    method: 'PATCH', body: JSON.stringify({ signed }),
  });
  return data.document;
}

export function deleteVaultDocument(id: number): Promise<{ id: number }> {
  return tendersRequest<{ id: number }>(`/vault/documents/${id}`, { method: 'DELETE' });
}

export function setTechnicalEvidence({ certificateId, contractId, linked }: { certificateId: number; contractId: number; linked: boolean }) {
  return tendersRequest<{ linked: boolean }>(`/vault/documents/${certificateId}/contracts/${contractId}`, {
    method: 'PUT', body: JSON.stringify({ linked }),
  });
}

export function setPublicTechnicalEvidence({ certificateId, contractKey, linked }: {
  certificateId: number; contractKey: string; linked: boolean;
}) {
  return tendersRequest<{ linked: boolean }>(`/vault/documents/${certificateId}/public-contract`, {
    method: 'PUT', body: JSON.stringify({ contractKey, linked }),
  });
}

export function addVaultAccountingYear(year: number) {
  return tendersRequest<{ year: number }>('/vault/accounting-years', { method: 'POST', body: JSON.stringify({ year }) });
}

export function vaultDocumentFilePath(id: number) {
  return `/vault/documents/${id}/download`;
}

export function fetchVaultDocumentFile(id: number, signal?: AbortSignal) {
  return fetchTenderDownload(vaultDocumentFilePath(id), signal);
}

export async function fetchPartnerSuggestions(cnpj: string, signal: AbortSignal) {
  const result = await tendersRequest<CompanyRegistry & { cnpj: string }>('/company/partners/preview', {
    method: 'POST', signal,
  });
  if (result.cnpj !== cnpj) throw new Error('Empresa alterada. Abra novamente o cadastro.');
  return result;
}

export function savePartners(cnpj: string, partners: PartnerImportItem[]) {
  return tendersRequest<{ created: number; linked: number; skipped: number }>('/company/partners/import', {
    method: 'POST', body: JSON.stringify({ cnpj, partners }),
  });
}

export function fetchVaultPeople(): Promise<VaultPersonList> {
  return tendersRequest<VaultPersonList>('/vault/people');
}

export async function createVaultPerson(body: NewVaultPerson): Promise<VaultPerson> {
  const data = await tendersRequest<{ person: VaultPerson }>('/vault/people', { method: 'POST', body: JSON.stringify(body) });
  return data.person;
}

export async function updateVaultPerson(id: number, changes: VaultPersonChanges): Promise<VaultPerson> {
  const data = await tendersRequest<{ person: VaultPerson }>(`/vault/people/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
  return data.person;
}

interface DependentChange {
  person: VaultPerson;
  warning: string | null;
  ownerName?: Pick<OwnerProfile, 'name' | 'lastName'>;
  accessCreated: boolean;
}

export async function saveDependent(body: {
  person: NewVaultPerson;
  personId?: number;
  userId?: number;
  password: string;
}): Promise<DependentChange> {
  const previousToken = getToken();
  const { token, ...change } = await tendersRequest<DependentChange & { token?: string }>(
    '/vault/people/dependent', { method: 'POST', body: JSON.stringify(body) },
  );
  if (previousToken && token) renewSessionToken(previousToken, token);
  return change;
}

/** Apaga a pessoa e os documentos dela. */
export function deleteVaultPerson(id: number): Promise<{ id: number; removedDocuments: number }> {
  return tendersRequest<{ id: number; removedDocuments: number }>(`/vault/people/${id}`, { method: 'DELETE' });
}
