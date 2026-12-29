import { getApiUrl } from './apiUrl';
import { getToken, logout } from './session';
import { NETWORK_ERROR_MESSAGE, TendersApiError, tendersErrorFrom } from './tendersApiError';

// Cliente da API de Licitações, com sessão própria e o status HTTP no erro.
// Um 401 encerra apenas a sessão deste produto.

interface ApiEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

const SUMMARY_TIMEOUT_MS = 15_000;

/** Código do 403 de documento obrigatório pendente (task F): o app confere o acesso de novo e mostra as pendências. */
export const DOCUMENTS_PENDING_CODE = 'TENDERS_DOCUMENTS_PENDING';
const accessEvents = new EventTarget();

export function subscribeToDocumentsPending(listener: () => void): () => void {
  accessEvents.addEventListener('documents-pending', listener);
  return () => accessEvents.removeEventListener('documents-pending', listener);
}

async function apiResponse(apiPath: string, init: RequestInit, token: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  try {
    return await fetch(`${getApiUrl()}${apiPath}`, { ...init, headers });
  } catch (error) {
    if (init.signal?.aborted) throw init.signal.reason ?? error;
    throw new TendersApiError(NETWORK_ERROR_MESSAGE, 0);
  }
}

async function readJson(response: Response, init: RequestInit): Promise<unknown> {
  return response.json().catch((error: unknown) => {
    if (init.signal?.aborted) throw init.signal.reason ?? error;
    return null;
  });
}

/** Pedido à API (`apiPath` a partir de /api, ex.: `/tenders/access`). Devolve `data`. */
export async function apiJson<T>(apiPath: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const response = await apiResponse(apiPath, init, token);
  const payload = await readJson(response, init);
  if (response.status === 401) {
    if (token && token === getToken()) logout(token);
    throw tendersErrorFrom(401, payload);
  }
  const envelope = payload && typeof payload === 'object' ? payload as ApiEnvelope<T> : null;
  if (response.status === 403 && (envelope as { code?: unknown } | null)?.code === DOCUMENTS_PENDING_CODE) {
    accessEvents.dispatchEvent(new Event('documents-pending'));
  }
  if (!response.ok || envelope?.success === false) {
    throw tendersErrorFrom(response.status, payload);
  }
  if (!envelope) throw new TendersApiError(NETWORK_ERROR_MESSAGE, 502);
  return ('data' in envelope ? envelope.data : payload) as T;
}

/** Pedido às rotas do módulo (`/api/tenders...`). */
export function tendersRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  return apiJson<T>(`/tenders${path}`, init);
}

export async function fetchTenderDownload(path: string, signal?: AbortSignal, timeoutMs = 60_000): Promise<{ blob: Blob; filename: string }> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const init: RequestInit = { signal: signal ? AbortSignal.any([timeout, signal]) : timeout, redirect: 'error' };
  const token = getToken();
  const response = await apiResponse(`/tenders${path}`, init, token);
  if (!response.ok) {
    const payload = await readJson(response, init);
    if (response.status === 401 && token && token === getToken()) logout(token);
    throw tendersErrorFrom(response.status, payload);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  if (!/^attachment(?:;|$)/i.test(disposition)) throw new TendersApiError('A resposta não contém um arquivo para baixar.', 502);
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const fallback = /filename="([^"]+)"/i.exec(disposition)?.[1] ?? 'documento';
  let filename = fallback;
  if (encoded) {
    try { filename = decodeURIComponent(encoded); } catch { /* Usa o nome ASCII da mesma resposta. */ }
  }
  const blob = await response.blob();
  if (blob.size === 0) throw new TendersApiError('A fonte retornou um arquivo vazio.', 502);
  return { blob, filename };
}

/** Limita cada tentativa de leitura e respeita o cancelamento da tela. */
export async function tendersSummaryRequest<T>(path: string, signal?: AbortSignal, timeoutMs = SUMMARY_TIMEOUT_MS, init?: RequestInit): Promise<T> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => {
    controller.abort(new TendersApiError('A consulta demorou mais que o esperado. Tente de novo em instantes.', 408));
  }, timeoutMs);
  try {
    return await tendersRequest<T>(path, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

/** Keep explicit keyword lists in the JSON body to stay within HTTP request line limits. */
export function tendersListRequest<T>(path: string, query: string, signal?: AbortSignal, timeoutMs?: number): Promise<T> {
  const params = new URLSearchParams(query);
  const terms = params.getAll('term');
  params.delete('term');
  if (terms.length === 0) {
    return tendersSummaryRequest<T>(params.size ? `${path}?${params}` : path, signal, timeoutMs);
  }
  return tendersSummaryRequest<T>(`${path}/search${params.size ? `?${params}` : ''}`, signal, timeoutMs, {
    method: 'POST',
    body: JSON.stringify({ terms }),
  });
}
