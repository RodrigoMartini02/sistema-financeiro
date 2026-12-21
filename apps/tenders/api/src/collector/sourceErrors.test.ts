import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMunicipalWindow } from './municipalSources';
import { readMunicipalFile } from './municipalSourceIo';
import {
  isSourceUnavailable,
  markSourceOutage,
  sourceStatusError,
  SourceUnavailableError,
  stoppedBySourceOutage,
} from './sourceErrors';
import { readTcePeSource } from './tcePeSource';

async function drain<T>(source: AsyncIterable<T>): Promise<void> {
  for await (const _ of source) { /* consome */ }
}

test('HTTP 408, 429 e 5xx passageiros são fonte fora do ar; 404, 400 e 403 continuam falha comum', () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.ok(sourceStatusError(`HTTP ${status}`, status) instanceof SourceUnavailableError, String(status));
  }
  for (const status of [400, 403, 404, 410]) {
    const error = sourceStatusError(`HTTP ${status}`, status);
    assert.ok(!(error instanceof SourceUnavailableError), String(status));
    assert.equal(error.message, `HTTP ${status}`);
  }
});

test('timeout da requisição e queda de rede do fetch contam como fonte fora do ar; erro do banco não', () => {
  assert.ok(isSourceUnavailable(new DOMException('The operation was aborted due to timeout', 'TimeoutError')));
  assert.ok(isSourceUnavailable(new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) })));
  assert.ok(isSourceUnavailable(new Error('lote', { cause: new SourceUnavailableError('TCE-PE retornou HTTP 503') })));
  assert.ok(!isSourceUnavailable(new Error('Failed query', { cause: Object.assign(new Error('Connection terminated'), { code: 'ECONNRESET' }) })));
  assert.ok(!isSourceUnavailable(new Error('Resposta incompleta ou incompatível do TCE-PE.')));
  assert.ok(!isSourceUnavailable(new TypeError('x is not a function')));
  assert.ok(!isSourceUnavailable(null));
});

test('a execução interrompida por fonte fora do ar fica marcada nos detalhes', () => {
  const down: Record<string, unknown> = {};
  markSourceOutage(down, new SourceUnavailableError('TCE-PE retornou HTTP 503'));
  assert.ok(stoppedBySourceOutage(down));
  const broken: Record<string, unknown> = {};
  markSourceOutage(broken, new Error('formato novo'));
  assert.ok(!stoppedBySourceOutage(broken));
  assert.ok(!stoppedBySourceOutage(undefined));
});

test('TCE-PE com 503 é fonte fora do ar; com 404, falha comum', async () => {
  const window = parseMunicipalWindow('tce-pe:2611606:2022');
  const answering = (status: number): typeof fetch => async () => new Response('indisponível', { status });
  await assert.rejects(drain(readTcePeSource(window, 'notices', answering(503))), SourceUnavailableError);
  await assert.rejects(drain(readTcePeSource(window, 'notices', answering(404))), (error: unknown) =>
    error instanceof Error && !(error instanceof SourceUnavailableError) && /HTTP 404/.test(error.message));
});

test('arquivo de fonte municipal com 503 é fonte fora do ar; acima do limite continua falha comum', async () => {
  await assert.rejects(readMunicipalFile(new Response('x', { status: 503 }), 10), SourceUnavailableError);
  await assert.rejects(readMunicipalFile(new Response('conteúdo grande', { headers: { 'content-length': '999' } }), 10),
    (error: unknown) => error instanceof Error && !(error instanceof SourceUnavailableError));
});
