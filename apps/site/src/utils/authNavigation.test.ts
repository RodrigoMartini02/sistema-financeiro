import assert from 'node:assert/strict';
import test from 'node:test';
import { consumeGoogleAttempt, destinationAfterAuth, companyProfileDestination, googleOAuthUrl, googleReturnSolution, solutionFromGoogleState } from './authNavigation';

test('revisão societária abre no perfil preservando a página de destino', () => {
  assert.equal(companyProfileDestination('/licitacoes/app/buscar?uf=SC#inicio'),
    '/licitacoes/app/buscar?uf=SC&config=perfil#inicio');
});

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, value); },
  };
}

test('Google: o retorno precisa de uma tentativa válida, na mesma aba e de uso único', () => {
  const storage = memoryStorage();
  for (const solution of ['finance', 'tenders'] as const) {
    const url = new URL(googleOAuthUrl(solution, 'https://fingerence.com.br/index.html', 'client-id', storage, 1_000));
    const state = url.searchParams.get('state');
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'), 'https://fingerence.com.br/index.html');
    assert.equal(googleReturnSolution(state, storage), solution);
    assert.equal(consumeGoogleAttempt(solution, `google-oauth:${solution}`, storage, 2_000), false);
    assert.equal(consumeGoogleAttempt(solution, state, memoryStorage(), 2_000), false);
    assert.equal(consumeGoogleAttempt(solution, state, storage, 2_000), true);
    assert.equal(consumeGoogleAttempt(solution, state, storage, 2_000), false);
  }
  assert.equal(solutionFromGoogleState(null), null);
  assert.equal(solutionFromGoogleState('google-oauth'), null);
  assert.equal(solutionFromGoogleState('google-oauth:other'), null);
});

test('Google: uma nova tentativa substitui a anterior e a tentativa expirada é rejeitada', () => {
  const storage = memoryStorage();
  const start = () => new URL(googleOAuthUrl('tenders', 'https://fingerence.com.br/index.html', 'client-id', storage, 1_000)).searchParams.get('state');
  const oldState = start();
  const state = start();
  assert.notEqual(oldState, state);
  assert.equal(consumeGoogleAttempt('tenders', oldState, storage, 2_000), false);
  assert.equal(consumeGoogleAttempt('tenders', state, storage, 601_001), false);
});

test('destino: Finanças distingue app e assistente, Licitações aceita somente caminhos internos do app', () => {
  assert.equal(destinationAfterAuth('finance', null), '/app.html');
  assert.equal(destinationAfterAuth('finance', 'assistant'), '/assistant.html');
  assert.equal(destinationAfterAuth('finance', 'tenders'), '/app.html');
  assert.equal(destinationAfterAuth('tenders', null), '/licitacoes/app/buscar');
  assert.equal(destinationAfterAuth('tenders', 'assistant'), '/licitacoes/app/buscar');
  assert.equal(destinationAfterAuth('tenders', '/licitacoes/app'), '/licitacoes/app');
  assert.equal(destinationAfterAuth('tenders', '/licitacoes/app/contratos?pagina=2#lista'), '/licitacoes/app/contratos?pagina=2#lista');
  assert.equal(destinationAfterAuth('tenders', '/licitacoes/app?config=assinatura'), '/licitacoes/app?config=assinatura');
  const contract = '/licitacoes/app/contratos/11222333000181-2-000001%2F2026';
  assert.equal(destinationAfterAuth('tenders', contract), contract);
  assert.equal(destinationAfterAuth('tenders', '/licitacoes/app/../?entrar=1'), '/licitacoes/app/buscar');
  assert.equal(destinationAfterAuth('tenders', '/licitacoes/app/%2f%5c'), '/licitacoes/app/buscar');
  assert.equal(destinationAfterAuth('tenders', '/licitacoes/app/%2f..%2f..%2fconta'), '/licitacoes/app/buscar');
  assert.equal(destinationAfterAuth('tenders', '//example.com/licitacoes/app/contratos'), '/licitacoes/app/buscar');
});
