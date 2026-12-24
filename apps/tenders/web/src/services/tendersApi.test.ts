import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { DOCUMENTS_PENDING_CODE, subscribeToDocumentsPending, tendersListRequest, tendersRequest, tendersSummaryRequest } from './tendersApi';
import { TendersApiError, tenderReadRetry } from './tendersApiError';

before(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { hostname: 'localhost', port: '5173' } },
  });
});

after(() => {
  Reflect.deleteProperty(globalThis, 'window');
});

test('403 de documento obrigatório pendente avisa o app; outro 403, não (task F)', async (context) => {
  let warned = 0;
  const unsubscribe = subscribeToDocumentsPending(() => { warned += 1; });
  let code: string | undefined = DOCUMENTS_PENDING_CODE;
  context.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, code, message: 'Pendente' }, { status: 403 }));
  await assert.rejects(tendersRequest('/notices'), (error: unknown) => error instanceof TendersApiError && error.status === 403);
  code = undefined;
  await assert.rejects(tendersRequest('/notices'));
  unsubscribe();
  code = DOCUMENTS_PENDING_CODE;
  await assert.rejects(tendersRequest('/notices'));
  assert.equal(warned, 1);
});

test('a lista geral mantém GET, e a lista de termos vai no corpo com os filtros e a página na query', async (context) => {
  const terms = Array.from({ length: 30 }, (_, index) => `漢`.repeat(78) + String(index).padStart(2, '0'));
  const filters = new URLSearchParams('catalogSphere=M&termsMode=OU&page=1&perPage=30&read=page');
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Response.json({ success: true, data: { items: [] } });
  });

  for (const path of ['/notices', '/contracts']) {
    await tendersListRequest(path, filters.toString());
    const query = new URLSearchParams(filters);
    terms.forEach((term) => query.append('term', term));
    await tendersListRequest(path, query.toString());
    const [general, explicit] = calls.splice(0);
    assert.ok(general && explicit);
    assert.equal(general.url, `/api/tenders${path}?${filters}`);
    assert.equal(general.init?.method ?? 'GET', 'GET');
    assert.equal(explicit.url, `/api/tenders${path}/search?${filters}`);
    assert.equal(explicit.init?.method, 'POST');
    assert.equal(new Headers(explicit.init.headers).get('content-type'), 'application/json');
    assert.deepEqual(JSON.parse(String(explicit.init.body)), { terms });
  }
});

function waitForAbort<T>(signal: AbortSignal): Promise<T> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Consulta cancelada', 'AbortError')), { once: true });
  });
}

test('um resumo sem corpo completo expira como erro transitório e permite nova tentativa', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let requestSignal: AbortSignal | undefined;
  context.mock.method(globalThis, 'fetch', async (_: RequestInfo | URL, init?: RequestInit) => {
    const signal = init?.signal;
    assert.ok(signal);
    requestSignal = signal;
    return new Response(new ReadableStream({
      async start(stream) {
        await waitForAbort(signal).catch((error: unknown) => stream.error(error));
      },
    }));
  });

  const request = tendersSummaryRequest('/dashboard', new AbortController().signal);
  const verify = assert.rejects(request, (error: unknown) =>
    error instanceof TendersApiError && error.status === 408 && tenderReadRetry.retry(0, error));
  await Promise.resolve();
  assert.ok(requestSignal);
  context.mock.timers.tick(14_999);
  assert.equal(requestSignal.aborted, false);
  context.mock.timers.tick(1);
  await verify;
});

test('sair da tela cancela a consulta sem gerar erro transitório', async (context) => {
  context.mock.method(globalThis, 'fetch', (_: RequestInfo | URL, init?: RequestInit) => {
    assert.ok(init?.signal);
    return waitForAbort<Response>(init.signal);
  });
  const navigation = new AbortController();
  const request = tendersSummaryRequest('/cnpj/11222333000181', navigation.signal);
  navigation.abort();
  await assert.rejects(request, (error: unknown) =>
    error === navigation.signal.reason && !tenderReadRetry.retry(0, error));
});
