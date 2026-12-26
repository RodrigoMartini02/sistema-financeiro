import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createAuthAdapter, lookupRegistrationCompany, resolveAuthApiBase, startGoogleLoginReturn } from './authService';
import { saveProductSession, sessionForSolution } from './session';
import { googleOAuthUrl } from '../utils/authNavigation';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
  };
}

function browserForTest(context: TestContext) {
  const location = new URL('http://localhost:5173/');
  const properties = {
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
    window: {
      location,
      history: {
        state: null,
        replaceState: (_state: unknown, _unused: string, url: URL) => { location.href = url.href; },
      },
    },
  };
  for (const [key, value] of Object.entries(properties)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    context.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return location;
}

test('Google: limpa a URL antes da troca e só usa o código uma vez', async (context) => {
  const location = browserForTest(context);
  const redirectUri = location.origin + '/index.html';
  const request = new URL(googleOAuthUrl('tenders', redirectUri, 'test-client'));
  const callback = new URL(redirectUri);
  callback.searchParams.set('code', 'test-code');
  callback.searchParams.set('state', request.searchParams.get('state')!);
  callback.searchParams.set('scope', 'openid email');
  callback.searchParams.set('iss', 'https://accounts.google.com');
  callback.hash = 'callback';
  location.href = callback.href;

  const fetchMock = context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(location.href, redirectUri);
    assert.equal(url, '/api/tenders/auth/google');
    assert.deepEqual(JSON.parse(String(options.body)), { code: 'test-code', redirect_uri: redirectUri });
    return Response.json({ success: true, data: { token: 'test-token', usuario: { id: 1 } } });
  });

  const first = startGoogleLoginReturn();
  assert.equal(first?.solution, 'tenders');
  assert.equal(startGoogleLoginReturn(), null);
  assert.deepEqual(await first?.completion, { session: { token: 'test-token', usuario: { id: 1 } } });

  location.href = callback.href;
  const replay = startGoogleLoginReturn();
  assert.equal(replay?.solution, 'tenders');
  assert.deepEqual(await replay?.completion, { error: 'Este retorno do Google não é mais válido. Comece a entrada novamente.' });
  assert.equal(location.href, redirectUri);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('Google: e-mail sem conta volta com o passe de cadastro, sem abrir sessão', async (context) => {
  const location = browserForTest(context);
  const redirectUri = location.origin + '/index.html';
  const request = new URL(googleOAuthUrl('tenders', redirectUri, 'test-client'));
  const callback = new URL(redirectUri);
  callback.searchParams.set('code', 'test-code');
  callback.searchParams.set('state', request.searchParams.get('state')!);
  location.href = callback.href;
  context.mock.method(globalThis, 'fetch', async () => Response.json({
    success: true, data: { signupRequired: true, signupToken: 'signup-token', email: 'nova@empresa.test', name: 'Nova Pessoa' },
  }));

  const result = await startGoogleLoginReturn()?.completion;
  assert.deepEqual(result, { signup: { signupToken: 'signup-token', email: 'nova@empresa.test', name: 'Nova Pessoa' } });
  assert.equal(sessionForSolution('tenders').getToken(), null);
});

test('cadastro pelo Google: envia o passe e os dados da empresa, nunca e-mail nem senha', async (context) => {
  browserForTest(context);
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(options?.body)) as Record<string, unknown> });
    return Response.json({ success: true, data: { token: 'new-token', usuario: { id: 3 } } });
  });
  await createAuthAdapter('tenders').registerCompanyWithGoogle('signup-token', {
    documento: '11.222.333/0001-81', razaoSocial: 'Empresa Ltda', ownerName: ' Dona ', dataAbertura: '2020-01-01',
  });
  assert.deepEqual(requests, [{
    url: '/api/tenders/auth/google/register',
    body: { signupToken: 'signup-token', documento: '11.222.333/0001-81', razao_social: 'Empresa Ltda', nome_responsavel: 'Dona', data_abertura: '2020-01-01' },
  }]);
  await assert.rejects(createAuthAdapter('finance').registerCompanyWithGoogle('t', { documento: '1', razaoSocial: 'X' }), /só de Licitações/);
  assert.equal(requests.length, 1);
});

test('pré-preenchimento do cadastro envia somente o CNPJ e permite cancelar a consulta', async (context) => {
  browserForTest(context);
  sessionForSolution('tenders').setSession('existing-token', { id: 2 });
  const { signal } = new AbortController();
  const company = { legalName: 'Empresa de teste', tradeName: null, openingDate: '2020-01-01' };
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    assert.equal(url, '/api/tenders/auth/company-lookup');
    assert.equal(options?.method, 'POST');
    assert.equal(options?.signal, signal);
    assert.equal(options?.credentials, 'omit');
    assert.equal(new Headers(options?.headers).has('Authorization'), false);
    assert.deepEqual(JSON.parse(String(options?.body)), { documento: '11222333000181' });
    return Response.json({ success: true, data: company });
  });
  assert.deepEqual(await lookupRegistrationCompany('11222333000181', signal), company);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('login público: cada solução usa sua API sem enviar o token da outra', async (context) => {
  browserForTest(context);
  const finance = sessionForSolution('finance');
  const tenders = sessionForSolution('tenders');
  finance.setSession('finance-token', { id: 1, nome: 'Finanças' });
  tenders.setSession('tenders-token', { id: 2, nome: 'Licitações' });

  const requests: Array<{ url: string; options: RequestInit | undefined }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, options });
    return Response.json({ success: true, data: { token: 'new-token', usuario: { id: 3 } } });
  });
  await createAuthAdapter('finance').login('finance@example.test', 'password');
  await createAuthAdapter('tenders').login('tenders@example.test', 'password');

  assert.deepEqual(requests.map((request) => request.url), ['/api/auth/login', '/api/tenders/auth/login']);
  assert.deepEqual(JSON.parse(String(requests[0]?.options?.body)), { documento: 'finance@example.test', senha: 'password' });
  assert.deepEqual(JSON.parse(String(requests[1]?.options?.body)), { email: 'tenders@example.test', senha: 'password' }, 'Licitações entra só pelo e-mail');
  for (const request of requests) {
    assert.equal(new Headers(request.options?.headers).has('Authorization'), false);
  }
  assert.equal(finance.getToken(), 'finance-token');
  assert.equal(tenders.getToken(), 'tenders-token');
});

test('login público: uma falha de rede apresenta mensagem em português', async (context) => {
  browserForTest(context);
  context.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(createAuthAdapter('tenders').login('tenders@example.test', 'password'),
    { message: 'Não foi possível falar com o servidor. Tente novamente.' });
});

test('login público: APIs configuradas por produto preservam prefixos, callback Google e sessões', async (context) => {
  browserForTest(context);
  sessionForSolution('finance').setSession('finance-token', { id: 1 });
  sessionForSolution('tenders').setSession('tenders-token', { id: 2 });
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(options?.body)) as Record<string, unknown> });
    assert.equal(new Headers(options?.headers).has('Authorization'), false);
    return Response.json({ success: true, data: { token: 'new-token', usuario: { id: 3 } } });
  });

  await createAuthAdapter('finance', ' https://finance.example.test/api/ ').login('finance@example.test', 'password');
  await createAuthAdapter('tenders', 'https://tenders.example.test/api/').googleLogin('code', 'https://fingerence.com.br/index.html');
  assert.deepEqual(requests, [
    { url: 'https://finance.example.test/api/auth/login', body: { documento: 'finance@example.test', senha: 'password' } },
    { url: 'https://tenders.example.test/api/tenders/auth/google', body: { code: 'code', redirect_uri: 'https://fingerence.com.br/index.html' } },
  ]);
  assert.equal(sessionForSolution('finance').getToken(), 'finance-token');
  assert.equal(sessionForSolution('tenders').getToken(), 'tenders-token');
});

test('bases de autenticação: proxy local e produção usam a API do produto, mesmo sem configuração', () => {
  const vite = { hostname: 'localhost', port: '5173' };
  const local = { hostname: '127.0.0.1', port: '' };
  const deployed = { hostname: 'fingerence.com.br', port: '' };
  for (const solution of ['finance', 'tenders'] as const) {
    const productionApi = solution === 'tenders'
      ? 'https://fingerence-licitacoes-api.onrender.com/api'
      : 'https://sistema-financeiro-backend-o199.onrender.com/api';
    assert.equal(resolveAuthApiBase(solution, vite), '/api');
    assert.equal(resolveAuthApiBase(solution, deployed), productionApi);
    assert.equal(resolveAuthApiBase(solution, deployed, '   '), productionApi);
  }
  assert.equal(resolveAuthApiBase('finance', local), 'http://localhost:3010/api');
  assert.equal(resolveAuthApiBase('tenders', local), 'http://localhost:3011/api');
});

test('cadastro de Licitações usa os dados da empresa, sem modulo e sem enquadramento; PF é recusada antes da rede', async (context) => {
  browserForTest(context);
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(options?.body)) as Record<string, unknown> });
    return Response.json({ success: true, data: { token: 'new-token', usuario: { id: 3 } } });
  });
  const auth = createAuthAdapter('tenders');
  await auth.registerCompany({
    documento: '11222333000181',
    razaoSocial: 'Empresa Ltda',
    ownerName: '  Pessoa Responsável  ',
    nomeFantasia: 'Empresa',
    enquadramento: 'LTDA',
    dataAbertura: '2020-01-01',
    email: 'company@example.test',
    senha: 'password',
  });
  assert.deepEqual(requests, [{
    url: '/api/tenders/auth/register',
    body: {
      documento: '11222333000181',
      razao_social: 'Empresa Ltda',
      nome_responsavel: 'Pessoa Responsável',
      nome_fantasia: 'Empresa',
      data_abertura: '2020-01-01',
      email: 'company@example.test',
      senha: 'password',
    },
  }]);
  assert.equal('enquadramento' in requests[0].body, false, 'porte e tipo jurídico vêm da consulta do CNPJ, no app');
  await assert.rejects(auth.registerPersonal({ nome: 'Pessoa', documento: '123', email: 'person@example.test', senha: 'password' }), /CNPJ/);
  assert.equal(requests.length, 1);
});

test('cadastro PJ de Finanças continua enviando o enquadramento (a mudança é só de Licitações)', async (context) => {
  browserForTest(context);
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(options?.body)) as Record<string, unknown> });
    return Response.json({ success: true, data: { token: 'new-token', usuario: { id: 3 } } });
  });
  await createAuthAdapter('finance').registerCompany({
    documento: '11222333000181',
    razaoSocial: 'Empresa Ltda',
    enquadramento: 'LTDA',
    email: 'company@example.test',
    senha: 'password',
  });
  assert.equal(requests[0].url, '/api/auth/register');
  assert.equal(requests[0].body['enquadramento'], 'LTDA');
});

test('Google e recuperação de Licitações ficam nas rotas próprias, inclusive o 401 sem apagar sessões', async (context) => {
  browserForTest(context);
  sessionForSolution('finance').setSession('finance-token', { id: 1 });
  sessionForSolution('tenders').setSession('tenders-token', { id: 2 });
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  context.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(options?.body)) as Record<string, unknown> });
    return Response.json({ success: false, message: 'Código inválido' }, { status: 401 });
  });
  const auth = createAuthAdapter('tenders');
  await assert.rejects(auth.forgotPassword('company@example.test'), /Código inválido/);
  await assert.rejects(auth.verifyRecoveryCode('company@example.test', '123456'), /Código inválido/);
  await assert.rejects(auth.resetPassword('company@example.test', '123456', 'new-password'), /Código inválido/);
  await assert.rejects(auth.googleLogin('google-code', 'https://fingerence.com.br/index.html'), /Código inválido/);
  assert.deepEqual(requests.map((request) => request.url), [
    '/api/tenders/auth/forgot-password',
    '/api/tenders/auth/verify-recovery-code',
    '/api/tenders/auth/reset-password',
    '/api/tenders/auth/google',
  ]);
  assert.deepEqual(requests[2].body, { email: 'company@example.test', codigo: '123456', nova_senha: 'new-password' });
  assert.deepEqual(requests[3].body, { code: 'google-code', redirect_uri: 'https://fingerence.com.br/index.html' });
  assert.equal(sessionForSolution('finance').getToken(), 'finance-token');
  assert.equal(sessionForSolution('tenders').getToken(), 'tenders-token');
});

test('entrar em Licitações preserva Finanças e a origem do assistente; entrar em Finanças volta ao assistente', (context) => {
  browserForTest(context);
  const finance = sessionForSolution('finance');
  finance.setSession('finance-token', { id: 1 });
  finance.setLoginOrigin('assistant');
  assert.equal(saveProductSession('tenders', 'tenders-token', { id: 2 }), '/licitacoes/app/buscar');
  assert.equal(finance.getToken(), 'finance-token');
  assert.equal(saveProductSession('finance', 'new-finance-token', { id: 1 }), '/assistant.html');
  assert.equal(sessionForSolution('tenders').getToken(), 'tenders-token');
  assert.equal(saveProductSession('finance', 'new-finance-token', { id: 1 }), '/app.html');
});
