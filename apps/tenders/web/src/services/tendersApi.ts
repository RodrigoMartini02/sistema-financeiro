import { getApiUrl } from './apiUrl';
import { getToken, logout, selectedTenderAccount } from './session';
import { NETWORK_ERROR_MESSAGE, TendersApiError, tendersErrorFrom } from './tendersApiError';

// Cliente da API de Licitações, com sessão própria e o status HTTP no erro.
// Um 401 encerra apenas a sessão deste produto.

interface ApiEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

/** Pedido à API (`apiPath` a partir de /api, ex.: `/tenders/access`). Devolve `data`. */
export async function apiJson<T>(apiPath: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}${apiPath}`, { ...init, headers });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new TendersApiError(NETWORK_ERROR_MESSAGE, 0);
  }
  const payload: unknown = await response.json().catch(() => null);

  if (response.status === 401) {
    logout();
    throw tendersErrorFrom(401, payload);
  }
  const envelope = payload && typeof payload === 'object' ? payload as ApiEnvelope<T> : null;
  if (!response.ok || envelope?.success === false) {
    throw tendersErrorFrom(response.status, payload);
  }
  if (!envelope) throw new TendersApiError(NETWORK_ERROR_MESSAGE, 502);
  return ('data' in envelope ? envelope.data : payload) as T;
}

/** Pedido às rotas do módulo (`/api/tenders...`). */
export function tendersRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const accountId = selectedTenderAccount();
  const [pathname, query] = path.split('?', 2);
  const params = new URLSearchParams(query);
  if (accountId && !params.has('accountId')) params.set('accountId', accountId);
  return apiJson<T>(`/tenders${pathname}${params.size ? `?${params}` : ''}`, init);
}
