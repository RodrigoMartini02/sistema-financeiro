import { createElement, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import type { TendersApiError } from '../services/tendersApiError';
import {
  addVaultAccountingYear,
  createVaultDocument,
  createVaultPerson,
  deleteVaultDocument,
  deleteVaultPerson,
  fetchVaultDocuments,
  fetchVaultPeople,
  setPublicTechnicalEvidence,
  setTechnicalEvidence,
  updateDeclarationSignature,
  updateVaultDocument,
  updateVaultPerson,
  vaultDocumentFilePath,
} from '../services/vaultService';
import type {
  NewVaultDocument,
  NewVaultPerson,
  VaultDocument,
  VaultDocumentChanges,
  VaultDocumentList,
  VaultPerson,
  VaultPersonChanges,
  VaultPersonList,
} from '../types';
import { AttachmentPreviewDialog } from '../components/AttachmentPreviewDialog';

// Cofre de documentos. A lista de documentos e a de pessoas ficam sob o mesmo prefixo: guardar, alterar ou apagar um
// documento ou uma pessoa lê as duas de novo (a pessoa mostra quantos documentos tem, e apagá-la leva os documentos).

/** Documentos da conta autenticada. */
export function useVaultDocuments() {
  return useQuery<VaultDocumentList, TendersApiError>({ queryKey: tendersQueryKeys.vaultDocuments, queryFn: fetchVaultDocuments });
}

/** As pessoas do cofre da conta, quando a tela precisa dos cadastros. */
export function useVaultPeople(enabled: boolean) {
  return useQuery<VaultPersonList, TendersApiError>({ queryKey: tendersQueryKeys.vaultPeople, queryFn: fetchVaultPeople, enabled });
}

function useInvalidateVault() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: tendersQueryKeys.vault });
}

/** Alterar as pessoas também muda a aba Sanções (os nomes e as consultas guardadas de cada uma: o CPF novo apaga as antigas). */
function useInvalidateVaultPeople() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: tendersQueryKeys.vault }),
      queryClient.invalidateQueries({ queryKey: tendersQueryKeys.sanctions }),
    ]);
}

export function useCreateVaultDocument() {
  const invalidate = useInvalidateVault();
  return useMutation<VaultDocument, TendersApiError, NewVaultDocument>({ mutationFn: createVaultDocument, onSuccess: invalidate });
}

export function useUpdateVaultDocument() {
  const invalidate = useInvalidateVault();
  return useMutation<VaultDocument, TendersApiError, { id: number; changes: VaultDocumentChanges }>({
    mutationFn: ({ id, changes }) => updateVaultDocument(id, changes),
    onSuccess: invalidate,
  });
}

export function useRecordDeclarationSignature() {
  const invalidate = useInvalidateVault();
  return useMutation<VaultDocument, TendersApiError, { id: number; signed: boolean }>({
    mutationFn: ({ id, signed }) => updateDeclarationSignature(id, signed),
    onSuccess: invalidate,
  });
}

export function useDeleteVaultDocument() {
  const invalidate = useInvalidateVault();
  return useMutation<{ id: number }, TendersApiError, number>({ mutationFn: deleteVaultDocument, onSuccess: invalidate });
}

export function useSetTechnicalEvidence() {
  const invalidate = useInvalidateVault();
  return useMutation({ mutationFn: setTechnicalEvidence, onSuccess: invalidate });
}

export function useSetPublicTechnicalEvidence() {
  const invalidate = useInvalidateVault();
  return useMutation({ mutationFn: setPublicTechnicalEvidence, onSuccess: invalidate });
}

export function useAddVaultAccountingYear() {
  const invalidate = useInvalidateVault();
  return useMutation({ mutationFn: addVaultAccountingYear, onSuccess: invalidate });
}

export function useOpenVaultDocument() {
  const [selected, open] = useState<Pick<VaultDocument, 'id' | 'fileName'> | null>(null);
  const preview = selected && createElement(AttachmentPreviewDialog, {
    key: selected.id,
    title: selected.fileName,
    path: vaultDocumentFilePath(selected.id),
    onClose: () => open(null),
  });
  return { open, preview };
}

export function useCreateVaultPerson() {
  const invalidate = useInvalidateVaultPeople();
  return useMutation<VaultPerson, TendersApiError, NewVaultPerson>({ mutationFn: createVaultPerson, onSuccess: invalidate });
}

export function useUpdateVaultPerson() {
  const invalidate = useInvalidateVaultPeople();
  return useMutation<VaultPerson, TendersApiError, { id: number; changes: VaultPersonChanges }>({
    mutationFn: ({ id, changes }) => updateVaultPerson(id, changes),
    onSuccess: invalidate,
  });
}

export function useDeleteVaultPerson() {
  const invalidate = useInvalidateVaultPeople();
  return useMutation<{ id: number; removedDocuments: number }, TendersApiError, number>({
    mutationFn: deleteVaultPerson,
    onSuccess: invalidate,
  });
}
