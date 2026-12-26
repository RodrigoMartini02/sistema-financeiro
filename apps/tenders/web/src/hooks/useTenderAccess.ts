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

const HTTP_PAYMENT_REQUIRED = 402;
const HTTP_FORBIDDEN = 403;

/**
 * Sem acesso liberado (403) ou com a assinatura vencida (402), voltar para a aba confere de novo: o titular pode ter
 * liberado o acesso ou renovado enquanto isso, e a pessoa entra sem sair e entrar.
 */
export function shouldRecheckAccessOnFocus(state: { status: string; error: Pick<TendersApiError, 'status'> | null }): boolean {
  return state.status === 'error' && (state.error?.status === HTTP_FORBIDDEN || state.error?.status === HTTP_PAYMENT_REQUIRED);
}

/** Conta, papel e permissões no módulo. A cobrança usa sua própria leitura. */
export function useTenderAccess(enabled: boolean) {
  return useQuery<TenderAccess, TendersApiError>({
    queryKey: tendersQueryKeys.access,
    queryFn: ({ signal }) => tendersSummaryRequest<TenderAccess>('/access?compact=1', signal),
    ...tenderForegroundRetry,
    enabled,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: (query) => shouldRecheckAccessOnFocus(query.state),
  });
}

export function useTenderAccountKey(): string | null {
  const account = useTenderAccess(true).data?.account;
  return account ? String(account.id) : null;
}
