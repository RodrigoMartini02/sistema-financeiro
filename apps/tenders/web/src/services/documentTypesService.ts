import type { DocumentTypeInfo } from '../types';
import { tendersRequest } from './tendersApi';

// Tipos de documento da conta (`/document-types`): cada conta cria os seus; arquivar tira o tipo das listas de escolha.

export type DocumentTypeInput = Omit<DocumentTypeInfo, 'id' | 'archived' | 'system'>;

export function fetchDocumentTypes(): Promise<DocumentTypeInfo[]> {
  return tendersRequest<DocumentTypeInfo[]>('/document-types');
}

export function createDocumentType(body: DocumentTypeInput): Promise<DocumentTypeInfo> {
  return tendersRequest<DocumentTypeInfo>('/document-types', { method: 'POST', body: JSON.stringify(body) });
}

export function updateDocumentType(id: string, body: DocumentTypeInput): Promise<DocumentTypeInfo> {
  return tendersRequest<DocumentTypeInfo>('/document-types/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(body) });
}

export function archiveDocumentType(id: string, archived: boolean): Promise<DocumentTypeInfo> {
  return tendersRequest<DocumentTypeInfo>('/document-types/' + encodeURIComponent(id) + '/archive', {
    method: 'PATCH', body: JSON.stringify({ archived }),
  });
}
