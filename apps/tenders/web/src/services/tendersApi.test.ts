import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { tendersSummaryRequest } from './tendersApi';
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
