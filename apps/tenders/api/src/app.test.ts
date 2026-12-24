import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { createTendersApp, type TendersAppDependencies } from './app';
import type { TendersDb } from './collector/database';
import type { ContractStoreAccess } from './contractStore/reader';
import { openTestContractStore, sampleContract } from './contractStore/storeTestSupport';
import { accountMembers, accounts, users } from './db/identity';
import { tenderContractFavorites, tenderDocuments, tenderMemberAccess, tenderPeople } from './db/schema';
import { createMemoryStorage } from './objectStorageTestSupport';
import { signTendersToken } from './services/authTokens';
import { CompanyLookupUnavailableError, CompanyNotFoundError, type CompanyLookup } from './services/companyLookup';

const AUTH_CONFIG = { jwtSecret: 'independent-tenders-api-test-secret-over-32-characters', jwtExpiresIn: '7d' };

function dependencies(options: { env?: NodeJS.ProcessEnv; healthFails?: boolean } = {}): TendersAppDependencies {
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ status: 'ativo', type: 'titular', document: '123', passwordVersion: 0 }] }) }) }),
  } as unknown as TendersDb;
  const contractStore: ContractStoreAccess = {
    query: async () => { throw new Error('The HTTP bootstrap must not start collection or query the store'); },
    status: () => ({ ready: false, revision: null, publishedAt: null, today: null, totals: null }),
  };
  return {
    api: { db, contractStore, userFiles: null, companyLookup: { lookup: async () => { throw new Error('Unexpected company lookup'); } }, now: () => new Date(), pncpDetails:{ fetchDetailList: async () => { throw new Error('Unexpected PNCP request'); } },
      // O banco daqui é simulado; o bloqueio por documento obrigatório tem os testes de banco dele.
      requiredDocumentsGate: false },
    auth: {
      db, config: AUTH_CONFIG, now: () => new Date(),
      sendRecoveryEmail: async () => { throw new Error('Unexpected email request'); },
      readGoogleProfile: async () => { throw new Error('Unexpected Google request'); },
    },
    checkDatabase: async () => { if (options.healthFails) throw new Error('postgres://private:password@finance/private'); },
    env: options.env ?? { NODE_ENV: 'production' },
  };
}

async function withApi(deps: TendersAppDependencies, run: (url: string) => Promise<void>): Promise<void> {
  const server = createTendersApp(deps).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test('API própria: health usa sua verificação de banco, sem depender de contratos prontos', async () => {
  for (const healthFails of [false, true]) {
    let checked = 0;
    const deps = dependencies({ healthFails });
    const check = deps.checkDatabase;
    deps.checkDatabase = async () => { checked += 1; await check(); };
    await withApi(deps, async (url) => {
      const response = await fetch(`${url}/health`);
      assert.equal(response.status, healthFails ? 503 : 200);
      assert.deepEqual(await response.json(), {
        status: healthFails ? 'error' : 'ok', service: 'tenders-api', database: healthFails ? 'disconnected' : 'connected',
      });
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
      assert.equal(response.headers.get('x-powered-by'), null);
      assert.ok(response.headers.get('strict-transport-security'));
    });
    assert.equal(checked, 1);
  }
});

test('Contratos abre pela página publicada e pesquisa até 30 etiquetas explícitas no corpo', async () => {
  type ContractListResponse = { data: { items: { contractObject: string }[]; hasNext: boolean; parsedQuery: { terms: string[] } } };
  const store = await openTestContractStore(Array.from({ length: 31 }, (_, index) =>
    sampleContract(index + 1, index === 0 ? { contractObject: 'Contratação de software' } : {})));
  try {
    const deps = dependencies();
    const db = {
      select: () => ({
        from: (table: unknown) => {
          if (table === users) return { where: () => ({ limit: async () => [{ status: 'ativo', type: 'titular', passwordVersion: 0 }] }) };
          if (table === accountMembers) return { where: () => ({ limit: async () => [] }) };
          if (table === accounts) return {
            innerJoin: () => ({ where: () => ({ orderBy: async () => [{ id: 5, name: 'Conta', type: 'empresa', hasAccess: true }] }) }),
          };
          assert.equal(table, tenderContractFavorites);
          return { where: async () => [] };
        },
      }),
      execute: async () => ({ rows: [{ ord: '1', frases: [' software '], trecho: null }] }),
    } as unknown as TendersDb;
    deps.api.db = db;
    deps.auth.db = db;
    deps.api.contractStore = store.reader;
    await withApi(deps, async (url) => {
      const token = signTendersToken({ id: 1, document: null, type: 'titular', passwordVersion: 0 }, AUTH_CONFIG);
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      const path = `${url}/api/tenders/contracts`;
      const filters = 'accountId=5&catalogSphere=M&includeClosed=true&excludeCommitments=true&sort=publishedDesc&read=page&perPage=30';
      const general = await fetch(`${path}?${filters}`, { headers });
      assert.equal(general.status, 200);
      assert.match(general.headers.get('server-timing') ?? '', /\binitial_page;/);
      assert.doesNotMatch(general.headers.get('server-timing') ?? '', /\bduckdb;/);
      const { data: page } = await general.json() as ContractListResponse;
      assert.equal(page.items.length, 30);
      assert.equal(page.hasNext, true);
      assert.deepEqual(page.parsedQuery.terms, []);

      const terms = ['software', ...Array.from({ length: 29 }, (_, i) => '漢'.repeat(78) + String(i).padStart(2, '0'))];
      const search = `${path}/search?${filters}&termsMode=OU`;
      const filtered = await fetch(search, { method: 'POST', headers, body: JSON.stringify({ terms }) });
      assert.equal(filtered.status, 200);
      const { data: result } = await filtered.json() as ContractListResponse;
      assert.deepEqual(result.parsedQuery.terms, terms);
      assert.deepEqual(result.items.map((item) => item.contractObject), ['Contratação de software']);
      assert.doesNotMatch(filtered.headers.get('server-timing') ?? '', /\binitial_page;/);
      const invalid = await fetch(search, { method: 'POST', headers, body: JSON.stringify({ terms: [...terms, 'outro termo'] }) });
      assert.equal(invalid.status, 400);
    });
  } finally {
    await store.close();
  }
});

test('API própria: auth e webhook públicos, demais rotas autenticadas e admin confere o papel atual', async () => {
  await withApi(dependencies(), async (url) => {
    assert.equal((await fetch(`${url}/api/tenders/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).status, 400);
    assert.equal((await fetch(`${url}/api/tenders/billing/webhook`, { method: 'POST' })).status, 200);
    assert.equal((await fetch(`${url}/api/tenders/billing/config`)).status, 401);
    assert.equal((await fetch(`${url}/api/tenders/admin/accounts`)).status, 401);
    assert.equal((await fetch(`${url}/api/tenders/notices/interests`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{"terms":[]}',
    })).status, 401);
    for (const path of ['notices', 'contracts']) {
      assert.equal((await fetch(`${url}/api/tenders/${path}/search`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"terms":["limpeza"]}',
      })).status, 401);
    }
    assert.equal((await fetch(`${url}/api/auth/login`, { method: 'POST' })).status, 404);

    const financeToken = jwt.sign({ id: 1 }, AUTH_CONFIG.jwtSecret);
    assert.equal((await fetch(`${url}/api/tenders/billing/config`, { headers: { Authorization: `Bearer ${financeToken}` } })).status, 401);
    const token = signTendersToken({ id: 1, document: null, type: 'admin', passwordVersion: 0 }, AUTH_CONFIG);
    const headers = { Authorization: `Bearer ${token}` };
    assert.equal((await fetch(`${url}/api/tenders/billing/config`, { headers })).status, 200);
    assert.equal((await fetch(`${url}/api/tenders/admin/accounts`, { headers })).status, 403);
  });
});

test('dados e logo da empresa: membros autorizados gerenciam os da própria conta', async () => {
  const deps = dependencies();
  const { storage, objects } = createMemoryStorage();
  const account = { id: 5, name: 'Empresa', legalName: 'Empresa de teste Ltda', type: 'empresa', hasAccess: true };
  let userType: 'membro' | 'titular' = 'membro';
  let hasMemberGrant = true;
  const db = {
    select: () => ({
      from: (table: unknown) => {
        if (table === users) return { where: () => ({ limit: async () => [{ status: 'ativo', type: userType, passwordVersion: 0 }] }) };
        if (table === accountMembers) return { where: () => ({ limit: async () => userType === 'membro' ? [{ accountId: account.id }] : [] }) };
        if (table === accounts) return {
          innerJoin: () => ({ where: () => ({ orderBy: async () => [account] }) }),
          where: () => ({ limit: async () => [{
            accountId: account.id, legalName: account.legalName, document: '11222333000181',
            legalNatureCode: null, legalNature: null, registrationStatus: null, mainCnaeCode: null, lookedUpAt: null,
          }] }),
        };
        // /access conta os documentos obrigatórios (task F): sem fichas nem documentos neste banco simulado.
        if (table === tenderPeople) return { where: () => ({ orderBy: async () => [] }) };
        if (table === tenderDocuments) return { where: () => ({ groupBy: async () => [] }) };
        assert.equal(table, tenderMemberAccess);
        return { where: () => ({ limit: async () => hasMemberGrant ? [{ userId: 1 }] : [] }) };
      },
    }),
  } as unknown as TendersDb;
  deps.api.db = db;
  deps.auth.db = db;
  deps.api.userFiles = storage;
  const logoBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  await storage.putObject('empresas/5/logo', logoBytes, 'image/jpeg');
  await storage.putObject('empresas/8/logo', logoBytes, 'image/jpeg');

  await withApi(deps, async (url) => {
    const company = `${url}/api/tenders/company`;
    const logo = `${company}/logo`;
    const sessionHeaders = () => ({ Authorization: `Bearer ${signTendersToken({ id: 1, document: null, type: userType, passwordVersion: 0 }, AUTH_CONFIG)}` });

    assert.equal((await fetch(logo)).status, 401);
    assert.equal((await fetch(company)).status, 401);
    const access = await fetch(`${url}/api/tenders/access?compact=1`, { headers: sessionHeaders() });
    assert.equal(access.status, 200);
    const accessData = await access.json() as {
      data: { account: { legalName: string }; permissions: { viewCompany: boolean; manageCompany: boolean } };
    };
    assert.equal(accessData.data.account.legalName, account.legalName);
    assert.equal(accessData.data.permissions.viewCompany, true);
    assert.equal(accessData.data.permissions.manageCompany, true);
    const ownLogo = await fetch(logo, { headers: sessionHeaders() });
    assert.equal(ownLogo.status, 200);
    assert.equal(ownLogo.headers.get('cache-control'), 'private, no-store');
    assert.match((await ownLogo.json() as { data: { url: string } }).data.url, /^memory:\/\/empresas\/5\/logo\?/);
    assert.equal((await fetch(`${logo}?accountId=8`, { headers: sessionHeaders() })).status, 404);
    const ownCompany = await fetch(company, { headers: sessionHeaders() });
    assert.equal(ownCompany.status, 200);
    assert.equal(ownCompany.headers.get('cache-control'), 'private, no-store');
    const { data: { company: profile } } = await ownCompany.json() as {
      data: { company: { accountId: number; legalName: string; document: string } };
    };
    assert.equal(profile.accountId, account.id);
    assert.equal(profile.legalName, account.legalName);
    assert.equal(profile.document, '11222333000181');
    assert.equal((await fetch(`${company}?accountId=8`, { headers: sessionHeaders() })).status, 404);
    assert.equal((await fetch(`${logo}?accountId=8`, { method: 'DELETE', headers: sessionHeaders() })).status, 404);
    assert.equal((await fetch(logo, { method: 'DELETE', headers: sessionHeaders() })).status, 200);
    assert.equal(objects.has('empresas/5/logo'), false);
    assert.ok(objects.has('empresas/8/logo'));
    await storage.putObject('empresas/5/logo', logoBytes, 'image/jpeg');

    hasMemberGrant = false;
    assert.equal((await fetch(logo, { headers: sessionHeaders() })).status, 403);
    assert.equal((await fetch(company, { headers: sessionHeaders() })).status, 403);
    assert.equal((await fetch(logo, { method: 'DELETE', headers: sessionHeaders() })).status, 403);

    userType = 'titular';
    assert.equal((await fetch(logo, { headers: sessionHeaders() })).status, 200);
    assert.equal((await fetch(logo, { method: 'DELETE', headers: sessionHeaders() })).status, 200);
    assert.equal(objects.has('empresas/5/logo'), false);
    assert.ok(objects.has('empresas/8/logo'));
  });
});

test('API própria: CORS aceita o site e preflight, recusa origem externa e localhost em produção', async () => {
  await withApi(dependencies(), async (url) => {
    const origin = 'https://fin-gerence.com.br';
    const preflight = await fetch(`${url}/api/tenders/notices`, {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'Authorization' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /\bPUT\b/);
    const health = await fetch(`${url}/health`, { headers: { Origin: origin } });
    assert.equal(health.headers.get('timing-allow-origin'), origin);
    assert.deepEqual(health.headers.get('access-control-expose-headers')?.split(/,\s*/), ['Server-Timing', 'Content-Disposition']);
    for (const blocked of ['https://externo.example', 'http://localhost:5173']) {
      const response = await fetch(`${url}/health`, { headers: { Origin: blocked } });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
      assert.equal(response.headers.get('timing-allow-origin'), null);
    }
  });
});

test('API própria: desenvolvimento permite Vite local; origens explícitas substituem as públicas', async () => {
  await withApi(dependencies({ env: { ALLOWED_ORIGINS: 'https://licitacoes.example' } }), async (url) => {
    for (const origin of ['http://localhost:5173', 'https://licitacoes.example']) {
      const response = await fetch(`${url}/health`, { headers: { Origin: origin } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('access-control-allow-origin'), origin);
      assert.equal(response.headers.get('strict-transport-security'), null);
    }
    assert.equal((await fetch(`${url}/health`, { headers: { Origin: 'https://fin-gerence.com.br' } })).status, 403);
  });
});

test('API própria: JSON inválido recebe erro de entrada sem expor o corpo', async () => {
  await withApi(dependencies(), async (url) => {
    const response = await fetch(`${url}/api/tenders/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"senha":"private-password"',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { success: false, message: 'JSON inválido.' });
  });
});

test('consulta do cadastro valida o CNPJ antes da fonte e projeta três campos públicos', async () => {
  const deps = dependencies();
  const documents: string[] = [];
  const cadastral = { legalName: 'Empresa de teste', tradeName: null, openingDate: '2020-01-01' };
  deps.api.companyLookup = {
    async lookup(document) {
      documents.push(document);
      return { ...cadastral, zipCode: '01000000', legalNature: 'Privada' } as CompanyLookup;
    },
  };
  await withApi(deps, async (url) => {
    const lookup = (documento: unknown) => fetch(`${url}/api/tenders/auth/company-lookup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documento }),
    });
    for (const invalid of ['11222333000180', '11.222.333/0001-81', 11222333000181, null]) {
      assert.equal((await lookup(invalid)).status, 400);
    }
    assert.deepEqual(documents, []);
    const response = await lookup('11222333000181');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, data: cadastral });
    assert.deepEqual(documents, ['11222333000181']);
  });
});

test('consulta do cadastro limita pedidos por origem e trata indisponibilidade e CNPJ ausente', async () => {
  const deps = dependencies();
  let calls = 0;
  deps.api.companyLookup = {
    async lookup() {
      calls += 1;
      if (calls === 1) throw new CompanyNotFoundError();
      throw new CompanyLookupUnavailableError('Detalhe privado da fonte');
    },
  };
  await withApi(deps, async (url) => {
    const lookup = (documento: string) => fetch(`${url}/api/tenders/auth/company-lookup`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documento }),
    });
    const missing = await lookup('11222333000181');
    const unavailable = await lookup('11222333000181');
    assert.equal(missing.status, 404);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { success: false, message: 'A consulta cadastral está indisponível.' });
    for (let i = 0; i < 58; i++) {
      const invalid = await lookup(String(i));
      assert.equal(invalid.status, 400);
      await invalid.json();
    }
    assert.equal((await lookup('11222333000181')).status, 429);
    assert.equal(calls, 2);
  });
});
