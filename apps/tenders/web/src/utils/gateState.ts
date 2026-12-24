import type { ExpiredSubscriptionInfo } from '../types';

// Entrada no módulo: o que a tela mostra conforme a sessão e a resposta de
// GET /api/tenders/access (escopo, seções 9.3 e 11; plano licitacoes-produto).

export type TendersGateState = 'login' | 'loading' | 'memberWithoutAccess' | 'expired' | 'documentsPending' | 'error' | 'ready';

export interface TendersGateInput {
  hasToken: boolean;
  accessStatus: 'pending' | 'success' | 'error';
  /** Status HTTP do erro de /access; 0 = sem resposta (rede). */
  errorStatus: number | null;
  /** `documentsPending` de /access: documentos obrigatórios faltando ou vencidos (task F). */
  documentsPending?: number;
}

const HTTP_UNAUTHORIZED = 401;
const HTTP_PAYMENT_REQUIRED = 402;
const HTTP_FORBIDDEN = 403;

/**
 * - sem token ou sessão vencida (401): login embutido;
 * - assinatura vencida (402): a assinatura para o titular, o aviso para o dependente;
 * - dependente sem acesso liberado (403): "sem acesso", pedindo ao titular;
 * - acesso liberado com documento obrigatório pendente: a tela de pendências (task F);
 * - qualquer outro erro: mensagem e "tentar de novo".
 */
export function resolveGateState({ hasToken, accessStatus, errorStatus, documentsPending = 0 }: TendersGateInput): TendersGateState {
  if (!hasToken) {
    return 'login';
  }
  if (accessStatus === 'pending') {
    return 'loading';
  }
  if (accessStatus === 'success') {
    return documentsPending > 0 ? 'documentsPending' : 'ready';
  }
  switch (errorStatus) {
    case HTTP_UNAUTHORIZED:
      return 'login';
    case HTTP_PAYMENT_REQUIRED:
      return 'expired';
    case HTTP_FORBIDDEN:
      return 'memberWithoutAccess';
    default:
      return 'error';
  }
}

/** `data` do 402: o papel de quem entrou e a conta vencida; null se a resposta não trouxer os dois. */
export function expiredInfoFrom(data: unknown): ExpiredSubscriptionInfo | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const { role, account } = data as Record<string, unknown>;
  if ((role !== 'TITULAR' && role !== 'DEPENDENTE') || typeof account !== 'object' || account === null) {
    return null;
  }
  const { id, name, type } = account as Record<string, unknown>;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || typeof name !== 'string' || type !== 'empresa') {
    return null;
  }
  return { role, account: { id, name, type } };
}
