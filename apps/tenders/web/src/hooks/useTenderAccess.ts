import { useQuery } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import { tendersSummaryRequest } from '../services/tendersApi';
import { tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import type { TendersPermissions } from '../utils/navigation';

export interface TenderAccount {
  id: number;
  name: string;
  legalName?: string;
  type: 'empresa';
}

/** Resposta de GET /api/tenders/access. */
export interface TenderAccess {
  account: TenderAccount;
  role: 'TITULAR' | 'DEPENDENTE';
  isPlatformAdmin: boolean;
  permissions: TendersPermissions;
  accounts: TenderAccount[];
  /** Documentos obrigatórios faltando ou vencidos (task F): com algum, o app mostra a tela de pendências. */
  documentsPending?: number;
}

/** Conta, papel e permissões no módulo. A cobrança usa sua própria leitura. */
export function useTenderAccess(enabled: boolean) {
  return useQuery<TenderAccess, TendersApiError>({
    queryKey: tendersQueryKeys.access,
    queryFn: ({ signal }) => tendersSummaryRequest<TenderAccess>('/access?compact=1', signal),
    ...tenderForegroundRetry,
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function useTenderAccountKey(): string | null {
  const account = useTenderAccess(true).data?.account;
  return account ? String(account.id) : null;
}
