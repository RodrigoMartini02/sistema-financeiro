import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import {
  fetchCompany, fetchCompanyLogo, lookupCompany, previewCompany, updateCompany, updateCompanyLogo,
  type CompanyLogo, type CompanyLookupSelection,
} from '../services/settingsService';
import type { TendersApiError } from '../services/tendersApiError';
import type { CompanyChange, CompanyUpdate } from '../types';

/**
 * Perfil da empresa (só o titular o lê). Busca de novo quando a seção abre, mas não ao voltar para a janela: o
 * formulário recomeça dos dados novos, e isso não deve acontecer no meio da digitação.
 */
export function useCompanyProfile(enabled = true) {
  return useQuery<CompanyChange, TendersApiError>({
    queryKey: tendersQueryKeys.company,
    queryFn: fetchCompany,
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
}

/**
 * Salvar a edição e consultar o CNPJ da conta. As duas devolvem o perfil já gravado. O nome da conta, que o app mostra,
 * acompanha a razão social e o nome fantasia, então o acesso (que traz o nome da conta) é buscado de novo.
 */
export function useCompanyMutations() {
  const queryClient = useQueryClient();
  const store = (change: CompanyChange) => {
    queryClient.setQueryData(tendersQueryKeys.company, change);
    void queryClient.invalidateQueries({ queryKey: tendersQueryKeys.access });
  };

  const save = useMutation<CompanyChange, TendersApiError, CompanyUpdate>({
    mutationFn: updateCompany,
    onSuccess: store,
  });
  const lookup = useMutation<CompanyChange, TendersApiError, CompanyLookupSelection>({
    mutationFn: lookupCompany,
    onSuccess: store,
  });

  const preview = useMutation<CompanyChange & { revision: string }, TendersApiError>({ mutationFn: previewCompany });

  return { save, preview, lookup };
}

export function useCompanyLogo(accountId: number, enabled = true) {
  return useQuery<CompanyLogo, TendersApiError>({
    queryKey: tendersQueryKeys.companyLogo(accountId),
    queryFn: fetchCompanyLogo,
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useCompanyLogoMutation(accountId: number) {
  const queryClient = useQueryClient();
  const queryKey = tendersQueryKeys.companyLogo(accountId);
  return useMutation<CompanyLogo, TendersApiError, string | null>({
    mutationFn: updateCompanyLogo,
    onSuccess: async (logo, image) => {
      await queryClient.cancelQueries({ queryKey, exact: true });
      // Use the confirmed upload in this tab even when the signed URL has not changed.
      queryClient.setQueryData(queryKey, logo.url && image ? { ...logo, url: image } : logo);
    },
  });
}
