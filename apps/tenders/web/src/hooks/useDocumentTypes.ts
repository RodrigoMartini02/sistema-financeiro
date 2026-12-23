import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  archiveDocumentType, createDocumentType, updateDocumentType, type DocumentTypeInput,
} from '../services/documentTypesService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { DocumentTypeInfo } from '../types';
import { useDomainLists } from './useDomainLists';

/** Os tipos de documento da conta, que chegam com as listas de domínio (`GET /domains`). */
export function useDocumentTypes(): DocumentTypeInfo[] | undefined {
  return useDomainLists().data?.documentTypes;
}

function useRefreshTypes() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: tendersQueryKeys.domains });
}

export function useCreateDocumentType() {
  const refresh = useRefreshTypes();
  return useMutation({ mutationFn: (body: DocumentTypeInput) => createDocumentType(body), onSuccess: refresh });
}

export function useUpdateDocumentType() {
  const refresh = useRefreshTypes();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: DocumentTypeInput }) => updateDocumentType(id, body),
    onSuccess: refresh,
  });
}

export function useArchiveDocumentType() {
  const refresh = useRefreshTypes();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => archiveDocumentType(id, archived),
    onSuccess: refresh,
  });
}

/** Um tipo novo com as opções desligadas: a tela de Configurações completa o resto. */
export function newDocumentTypeInput(name: string, page: DocumentTypeInfo['page'], owner: DocumentTypeInfo['owner']): DocumentTypeInput {
  return {
    name: name.trim(), page, owner, validityRequired: false, defaultValidityDays: null, latestOnly: false,
    accountingYear: false, linksContract: false, issuerUrl: null,
  };
}
