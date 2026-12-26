import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, describe, test } from 'node:test';
import bcrypt from 'bcryptjs';
import express from 'express';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { TendersDb } from '../collector/database';
import { closeLocalTestDatabase, databaseTestsSkipReason, localTestPool, withRollback } from '../collector/dbTestSupport';
import { accountMembers, accounts, profileEmailChanges, users } from '../db/identity';
import * as tenderTables from '../db/schema';
import { createRequireTenderAccess } from '../middleware/tenderAccess';
import { testCnpj, uniqueEmail } from '../services/apiTestSupport';
import { signTendersToken, verifyTendersToken, type TendersAuthConfig } from '../services/authTokens';
import type { GoogleProfile } from '../services/googleAuth';
import { confirmProfileEmailChange, startProfileEmailChange } from '../services/profileEmail';
import type { ProfileEmailChangeSender, RecoveryEmailSender } from '../services/recoveryEmail';
import { createTendersAuth } from './auth';
import { profileRoutes } from './profile';

const PASSWORD = 'http-test-password-1';
const CONFIG: TendersAuthConfig = { jwtSecret: 'tenders-http-test-secret-with-more-than-32-characters', jwtExpiresIn: '7d' };

interface SessionData {
  token: string;
  usuario: { id: number; nome: string; email: string; documento: string; tipo: 'titular' | 'admin' | 'membro' };
}

interface ApiResponse<T> {
  status: number;
  body: { success: boolean; data?: T; message?: string; user?: { id: number; type: string }; hasFinanceUser?: boolean };
}

type ApiCall = <T = SessionData>(method: string, path: string, body?: unknown, token?: string) => Promise<ApiResponse<T>>;

interface ApiOptions {
  sendRecoveryEmail?: RecoveryEmailSender;
  sendProfileEmailChange?: ProfileEmailChangeSender;
  readGoogleProfile?: (code: string, redirectUri: string) => Promise<GoogleProfile>;
}

async function withAuthApi(tx: TendersDb, run: (call: ApiCall) => Promise<void>, options: ApiOptions = {}): Promise<void> {
  const app = express();
  app.use(express.json());
  const auth = createTendersAuth({
    db: tx,
    config: CONFIG,
    now: () => new Date(),
    sendRecoveryEmail: options.sendRecoveryEmail ?? (async () => { throw new Error('Unexpected email request in test'); }),
    readGoogleProfile: options.readGoogleProfile ?? (async () => { throw new Error('Unexpected Google request in test'); }),
  }, { lookup: async () => { throw new Error('Unexpected company lookup in auth database test'); } });
  app.use('/api/tenders/auth', auth.authRoutes);
  app.use('/api/tenders/profile', auth.authenticate, createRequireTenderAccess(tx), profileRoutes({ db: tx, userFiles: null }, CONFIG, options.sendProfileEmailChange));
  app.get('/api/tenders/admin/probe', auth.authenticate, auth.requireAdmin, (_req, res) => res.json({ success: true }));
  app.get('/api/tenders/probe', auth.authenticate, (req, res) => {
    res.json({ success: true, user: req.tendersUser, hasFinanceUser: Object.hasOwn(req, 'user') });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const call: ApiCall = async <T>(method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/tenders${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() as ApiResponse<T>['body'] };
  };
  try {
    await run(call);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

function registration(seed: number, email = uniqueEmail('http')) {
  return { documento: testCnpj(seed), razao_social: `HTTP Test ${seed} Ltda`, email, senha: PASSWORD };
}

async function register(call: ApiCall, seed: number): Promise<SessionData> {
  const response = await call('POST', '/auth/register', registration(seed));
  assert.equal(response.status, 201);
  assert.ok(response.body.data);
  return response.body.data;
}

describe('rotas públicas e autenticação de Licitações (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('cadastro exige CNPJ válido, login próprio e devolve só a identidade pública', async () => {
    await withRollback(async (tx) => {
      await withAuthApi(tx, async (call) => {
        for (const invalid of [
          { ...registration(201), documento: '52998224725' },
          { ...registration(201), documento: '11222333000182' },
          { ...registration(201), razao_social: '' },
          { ...registration(201), nome_responsavel: '   ' },
          { ...registration(201), email: 'invalid' },
          { ...registration(201), senha: 'short' },
        ]) {
          assert.equal((await call('POST', '/auth/register', invalid)).status, 400);
        }
        const input = registration(201);
        const response = await call('POST', '/auth/register', input);
        assert.equal(response.status, 201);
        const session = response.body.data!;
        assert.deepEqual(Object.keys(session.usuario).sort(), ['documento', 'email', 'id', 'nome', 'sobrenome', 'status', 'tipo']);
        assert.equal(session.usuario.tipo, 'titular');
        assert.equal(session.usuario.nome, input.razao_social, 'compatibilidade com o formulário legado');
        assert.equal(verifyTendersToken(session.token, CONFIG).id, session.usuario.id);
        assert.equal((await call('POST', '/auth/register', { ...registration(202), email: input.email })).status, 400);
        assert.equal((await call('POST', '/auth/register', { ...registration(201), email: uniqueEmail('duplicate-cnpj') })).status, 400);

        assert.equal((await call('POST', '/auth/login', { email: input.email, senha: PASSWORD })).status, 200);
        assert.equal((await call('POST', '/auth/login', { email: input.documento, senha: PASSWORD })).status, 400, 'o CNPJ não abre mais o acesso');
        assert.equal((await call('POST', '/auth/login', { documento: input.email, senha: PASSWORD })).status, 400, 'o campo agora é email');
        assert.equal((await call('POST', '/auth/login', { email: input.email, senha: 'wrong-password' })).status, 401);
        assert.equal((await call('POST', '/auth/login', { email: uniqueEmail('missing'), senha: PASSWORD })).status, 401);
        assert.equal((await call('POST', '/auth/login', {})).status, 400);
        const named = await call('POST', '/auth/register', { ...registration(202), nome_responsavel: '  Nome da Pessoa Responsável  ' });
        assert.equal(named.status, 201);
        assert.equal(named.body.data?.usuario.nome, 'Nome da Pessoa Responsável');
        const [company] = await tx.select({ legalName: accounts.legalName }).from(accounts).where(eq(accounts.userId, named.body.data!.usuario.id));
        assert.equal(company?.legalName, registration(202).razao_social);
      });
    });
  });

  test('troca de e-mail confirma a identidade e invalida login, sessão e recuperação antigos', async () => {
    await withRollback(async (tx) => {
      const notices: Array<Parameters<ProfileEmailChangeSender>[0]> = [];
      let recoveryCode = '';
      let google: GoogleProfile;
      type Pending = { pending: { email: string; requestId: string } | null };
      await withAuthApi(tx, async (call) => {
        const owner = await register(call, 209);
        const other = await register(call, 210);
        const previousEmail = owner.usuario.email;
        const email = uniqueEmail('new-login');
        const path = '/profile/email';
        const googleRequest = { code: 'simulated-code', redirect_uri: 'http://localhost:5173/index.html' };
        google = { email: previousEmail, googleId: 'previous-google', name: null };
        assert.equal((await call('POST', '/auth/google', googleRequest)).status, 200);
        assert.equal((await call('POST', '/auth/forgot-password', { email: previousEmail })).status, 200);

        const requested = await call<Pending>('POST', path, { email, currentPassword: PASSWORD, userId: other.usuario.id }, owner.token);
        assert.equal(requested.status, 201);
        assert.equal(requested.body.data?.pending?.email, email);
        const requestId = requested.body.data!.pending!.requestId;
        assert.equal(notices[0]?.to, email);
        const code = notices[0]?.text.match(/\b\d{6}\b/)?.[0];
        assert.ok(code);
        const [stored] = await tx.select().from(profileEmailChanges).where(eq(profileEmailChanges.userId, owner.usuario.id));
        assert.equal(stored?.codeDigest.length, 64);
        assert.notEqual(stored?.codeDigest, code);

        assert.equal((await call<Pending>('GET', path, undefined, owner.token)).body.data?.pending?.email, email);
        assert.equal((await call<Pending>('GET', path, undefined, other.token)).body.data?.pending, null);
        assert.equal((await call('POST', `${path}/confirm`, { requestId, code }, other.token)).status, 410);
        assert.equal((await call('POST', '/auth/login', { email: previousEmail, senha: PASSWORD })).status, 200);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: PASSWORD })).status, 401);

        const confirmed = await call<{ profile: { email: string }; token: string }>('POST', `${path}/confirm`, { requestId, code }, owner.token);
        assert.equal(confirmed.status, 200);
        const token = confirmed.body.data?.token;
        assert.ok(token);
        assert.equal(confirmed.body.data?.profile.email, email);
        assert.equal(notices[1]?.to, previousEmail);
        assert.equal((await call('GET', '/profile', undefined, owner.token)).status, 401);
        assert.equal((await call('GET', '/profile', undefined, token)).status, 200);
        assert.equal((await call('POST', `${path}/confirm`, { requestId, code }, token)).status, 410);
        assert.equal((await call('POST', '/auth/login', { email: previousEmail, senha: PASSWORD })).status, 401);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: PASSWORD })).body.data?.usuario.id, owner.usuario.id);
        assert.equal((await call('POST', '/auth/verify-recovery-code', { email, codigo: recoveryCode })).status, 400);
        assert.equal((await call('POST', '/auth/google', googleRequest)).status, 403);
        google = { email, googleId: 'new-google', name: null };
        assert.equal((await call('POST', '/auth/google', googleRequest)).body.data?.usuario.id, owner.usuario.id);
      }, {
        sendProfileEmailChange: async (notice) => { notices.push(notice); },
        sendRecoveryEmail: async (notice) => { recoveryCode = notice.code; },
        readGoogleProfile: async () => google,
      });
    });
  });

  test('troca de e-mail limita tentativas e preserva o login em caso de falha ou vencimento', async () => {
    await withRollback(async (tx) => {
      let deliveryFails = true;
      let sentCode = '';
      type Pending = { pending: { email: string; requestId: string } | null };
      await withAuthApi(tx, async (call) => {
        const owner = await register(call, 211);
        const other = await register(call, 212);
        const token = owner.token;
        const path = '/profile/email';
        const email = uniqueEmail('email-delivery');
        const input = { email, currentPassword: PASSWORD };
        assert.equal((await call('POST', path, { ...input, currentPassword: 'wrong' }, token)).status, 400);
        assert.equal((await call('POST', path, { ...input, email: other.usuario.email }, token)).status, 409);
        assert.equal((await call('POST', path, input, token)).status, 502);
        assert.equal((await call<Pending>('GET', path, undefined, token)).body.data?.pending, null);
        assert.equal((await call('POST', '/auth/login', { email: owner.usuario.email, senha: PASSWORD })).status, 200);

        deliveryFails = false;
        const previous = await call<Pending>('POST', path, input, token);
        assert.equal(previous.status, 201);
        const previousId = previous.body.data?.pending?.requestId;
        const previousCode = sentCode;
        const latest = await call<Pending>('POST', path, input, token);
        assert.equal(latest.status, 201);
        const requestId = latest.body.data!.pending!.requestId;
        assert.notEqual(previousId, requestId);
        assert.equal((await call('POST', `${path}/confirm`, { requestId: previousId, code: previousCode }, token)).status, 410);
        const wrongCode = sentCode === '111111' ? '222222' : '111111';
        for (let attempt = 1; attempt <= 5; attempt++) {
          const wrong = await call('POST', `${path}/confirm`, { requestId, code: wrongCode }, token);
          assert.equal(wrong.status, attempt === 5 ? 429 : 400);
        }
        assert.equal((await call('POST', `${path}/confirm`, { requestId, code: sentCode }, token)).status, 429);
        await tx.update(profileEmailChanges).set({ expiresAt: '2000-01-01T00:00:00Z' }).where(eq(profileEmailChanges.userId, owner.usuario.id));
        assert.equal((await call('POST', `${path}/confirm`, { requestId, code: sentCode }, token)).status, 410);
        assert.equal((await call('POST', path, input, token)).status, 429);
        assert.equal((await call('POST', '/auth/login', { email: owner.usuario.email, senha: PASSWORD })).status, 200);
      }, { sendProfileEmailChange: async (notice) => {
        if (deliveryFails) throw new Error('Simulated email delivery failure');
        sentCode = notice.text.match(/\b\d{6}\b/)?.[0] ?? '';
      } });
    });
  });

  test('autenticação recusa token ausente, inválido, vencido ou de Finanças', async () => {
    await withRollback(async (tx) => {
      await withAuthApi(tx, async (call) => {
        const session = await register(call, 203);
        for (const token of [
          undefined,
          'invalid-token',
          jwt.sign({ id: session.usuario.id }, CONFIG.jwtSecret, { audience: 'licitacoes', expiresIn: -1 }),
          jwt.sign({ id: session.usuario.id, tipo: 'admin' }, CONFIG.jwtSecret, { expiresIn: '7d' }),
        ]) {
          assert.equal((await call('GET', '/probe', undefined, token)).status, 401);
        }
        const probe = await call('GET', '/probe', undefined, session.token);
        assert.equal(probe.status, 200);
        assert.equal(probe.body.user?.id, session.usuario.id);
        assert.equal(probe.body.hasFinanceUser, false);

        const absentUser = signTendersToken({ id: 2_000_000_000, document: null, type: 'admin', passwordVersion: 0 }, CONFIG);
        assert.equal((await call('GET', '/probe', undefined, absentUser)).status, 401);
      });
    });
  });

  test('status e permissão de admin vêm do banco a cada pedido', async () => {
    await withRollback(async (tx) => {
      await withAuthApi(tx, async (call) => {
        const session = await register(call, 204);
        const oldAdminToken = signTendersToken({ id: session.usuario.id, document: null, type: 'admin', passwordVersion: 0 }, CONFIG);
        assert.equal((await call('GET', '/admin/probe', undefined, oldAdminToken)).status, 403, 'tipo no token não promove a admin');
        await tx.update(users).set({ type: 'admin' }).where(eq(users.id, session.usuario.id));
        assert.equal((await call('GET', '/admin/probe', undefined, session.token)).status, 200);
        await tx.update(users).set({ type: 'titular' }).where(eq(users.id, session.usuario.id));
        assert.equal((await call('GET', '/admin/probe', undefined, oldAdminToken)).status, 403);
        for (const status of ['bloqueado', 'inativo'] as const) {
          await tx.update(users).set({ status }).where(eq(users.id, session.usuario.id));
          assert.equal((await call('GET', '/probe', undefined, session.token)).status, 401);
          assert.equal((await call('POST', '/auth/login', { email: session.usuario.email, senha: PASSWORD })).status, 403);
        }
      });
    });
  });

  test('senha opcional no perfil exige login recente e preserva o horário do login na sessão renovada', async () => {
    await withRollback(async (tx) => {
      let recoveryCode = '';
      await withAuthApi(tx, async (call) => {
        const owner = await register(call, 207);
        const other = await register(call, 208);
        const email = owner.usuario.email;
        const legacy = jwt.sign({ id: owner.usuario.id, tipo: 'titular' }, CONFIG.jwtSecret, { audience: 'licitacoes' });
        const now = Math.floor(Date.now() / 1000);
        const identity = { id: owner.usuario.id, document: owner.usuario.documento, type: 'titular' as const, passwordVersion: 0 };
        const recent = signTendersToken(identity, CONFIG, now - 120);
        const old = signTendersToken(identity, CONFIG, now - 20 * 60);
        const newPassword = 'new-profile-password-1';
        const input = { name: 'Nome com senha nova', newPassword };
        const path = '/profile';
        const tooLong = 'é'.repeat(37);

        assert.equal((await call('GET', '/probe', undefined, legacy)).status, 200);
        assert.equal((await call('PATCH', path, input)).status, 401);
        const savedProfile = await call<{ profile: { name: string }; token?: string }>(
          'PATCH', path, { name: 'Nome sem trocar senha', newPassword: '' }, old,
        );
        assert.equal(savedProfile.status, 200);
        assert.equal(savedProfile.body.data?.profile.name, 'Nome sem trocar senha');
        assert.equal(savedProfile.body.data?.token, undefined);
        const stale = await call('PATCH', path, input, old);
        assert.equal(stale.status, 403);
        assert.match(stale.body.message ?? '', /Entre novamente/);
        const untouched = await call<{ profile: { name: string } }>('GET', path, undefined, old);
        assert.equal(untouched.body.data?.profile.name, 'Nome sem trocar senha');
        assert.equal((await call('PATCH', path, { ...input, newPassword: 'short' }, recent)).status, 400);
        assert.equal((await call('PATCH', path, { ...input, newPassword: tooLong }, recent)).status, 400);
        assert.equal((await call('PATCH', path, { ...input, newPassword: PASSWORD }, recent)).status, 400);
        assert.equal((await call('POST', '/auth/forgot-password', { email })).status, 200);
        assert.match(recoveryCode, /^\d{6}$/);

        const changed = await call<{ token: string; profile: { name: string; inlinePasswordChangeAvailable: boolean } }>(
          'PATCH', path, { ...input, userId: other.usuario.id }, recent,
        );
        assert.equal(changed.status, 200);
        const renewedToken = changed.body.data?.token;
        assert.ok(renewedToken);
        assert.deepEqual(Object.keys(changed.body.data!).sort(), ['profile', 'token']);
        assert.equal(changed.body.data?.profile.name, input.name);
        assert.equal(changed.body.data?.profile.inlinePasswordChangeAvailable, true);
        assert.equal(verifyTendersToken(renewedToken, CONFIG).id, owner.usuario.id);
        assert.equal(verifyTendersToken(renewedToken, CONFIG).authenticatedAt, now - 120);
        assert.equal((await call('GET', path, undefined, renewedToken)).status, 200);
        assert.equal((await call('GET', '/probe', undefined, legacy)).status, 401);
        assert.equal((await call('GET', '/probe', undefined, owner.token)).status, 401);
        assert.equal((await call('GET', '/probe', undefined, other.token)).status, 200);
        assert.equal((await call('PATCH', path, input, renewedToken)).status, 429);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: PASSWORD })).status, 401);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: newPassword })).status, 200);
        assert.equal((await call('POST', '/auth/login', { email: other.usuario.email, senha: PASSWORD })).status, 200);
        assert.equal((await call('POST', '/auth/verify-recovery-code', { email, codigo: recoveryCode })).status, 400);
      }, { sendRecoveryEmail: async ({ code }) => { recoveryCode = code; } });
    });
  });

  test('dependente autorizado pode trocar a própria senha sem alterar o titular', async () => {
    await withRollback(async (tx) => {
      await withAuthApi(tx, async (call) => {
        const owner = await register(call, 213);
        const [account] = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, owner.usuario.id));
        assert.ok(account);
        const email = uniqueEmail('member-profile');
        const [member] = await tx.insert(users).values({
          name: 'Dependente de teste', email, password: await bcrypt.hash(PASSWORD, 4), type: 'membro',
        }).returning({ id: users.id });
        assert.ok(member);
        await tx.insert(accountMembers).values({ accountId: account.id, userId: member.id });
        await tx.insert(tenderTables.tenderMemberAccess).values({ accountId: account.id, userId: member.id });
        const entered = await call('POST', '/auth/login', { email: email, senha: PASSWORD });
        assert.equal(entered.status, 200);
        const token = entered.body.data!.token;
        const newPassword = 'member-new-credential';
        const saved = await call<{ token: string; profile: { userId: number } }>(
          'PATCH', '/profile', { userId: owner.usuario.id, newPassword }, token,
        );
        assert.equal(saved.status, 200);
        assert.equal(saved.body.data?.profile.userId, member.id);
        assert.equal((await call('GET', '/profile', undefined, token)).status, 401);
        assert.equal((await call('GET', '/profile', undefined, saved.body.data?.token)).status, 200);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: newPassword })).status, 200);
        assert.equal((await call('POST', '/auth/login', { email: owner.usuario.email, senha: PASSWORD })).status, 200);
      });
    });
  });

  test('duas confirmações concorrentes consomem o código de e-mail uma vez', async () => {
    const db = drizzle(localTestPool(), { schema: tenderTables });
    const scope = await db.transaction(async (tx) => {
      const [user] = await tx.insert(users).values({
        name: 'Titular concorrência', email: uniqueEmail('email-concurrent'), password: await bcrypt.hash(PASSWORD, 4),
      }).returning({ id: users.id });
      assert.ok(user);
      const [account] = await tx.insert(accounts).values({ userId: user.id, name: 'Conta concorrência' }).returning({ id: accounts.id });
      assert.ok(account);
      return { userId: user.id, accountId: account.id, passwordVersion: 0 };
    });
    try {
      const email = uniqueEmail('confirmed-concurrent');
      const now = new Date();
      const { pending, code } = await startProfileEmailChange(db, scope, { email, currentPassword: PASSWORD }, CONFIG.jwtSecret, now);
      const input = { requestId: pending.requestId, code };
      const results = await Promise.allSettled([
        confirmProfileEmailChange(db, scope, input, CONFIG.jwtSecret, now),
        confirmProfileEmailChange(db, scope, input, CONFIG.jwtSecret, now),
      ]);
      assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
      const [updated] = await db.select({ email: users.email, version: users.passwordVersion }).from(users).where(eq(users.id, scope.userId));
      assert.deepEqual(updated, { email, version: 1 });
    } finally {
      await db.delete(users).where(eq(users.id, scope.userId));
    }
  });

  test('recuperação por HTTP usa o e-mail simulado e o código só redefine uma vez', async () => {
    await withRollback(async (tx) => {
      let sent: { to: string; code: string } | undefined;
      await withAuthApi(tx, async (call) => {
        const session = await register(call, 205);
        const email = session.usuario.email;
        assert.equal((await call('POST', '/auth/forgot-password', { email })).status, 200);
        assert.equal(sent?.to, email);
        assert.match(sent!.code, /^\d{6}$/);
        assert.equal((await call('POST', '/auth/verify-recovery-code', { email, codigo: 'wrong' })).status, 400);
        assert.equal((await call('POST', '/auth/verify-recovery-code', { email, codigo: sent!.code })).status, 200);
        assert.equal((await call('POST', '/auth/reset-password', { email, codigo: sent!.code, nova_senha: 'short' })).status, 400);
        const reset = { email, codigo: sent!.code, nova_senha: 'new-http-password-2' };
        assert.equal((await call('POST', '/auth/reset-password', reset)).status, 200);
        assert.equal((await call('GET', '/probe', undefined, session.token)).status, 401);
        assert.equal((await call('POST', '/auth/reset-password', reset)).status, 400);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: PASSWORD })).status, 401);
        assert.equal((await call('POST', '/auth/login', { email: email, senha: reset.nova_senha })).status, 200);
      }, { sendRecoveryEmail: async (input) => { sent = input; } });
    });
  });

  test('Google por HTTP: e-mail novo recebe o passe de cadastro; conta existente entra; respeita bloqueio', async () => {
    await withRollback(async (tx) => {
      let profile: GoogleProfile = { email: uniqueEmail('missing-google'), googleId: 'google-test-id', name: 'Pessoa Google' };
      await withAuthApi(tx, async (call) => {
        const session = await register(call, 206);
        const request = { code: 'simulated-code', redirect_uri: 'http://localhost:5173/index.html' };
        assert.equal((await call('POST', '/auth/google', {})).status, 400);
        const signup = await call<{ signupRequired: boolean; signupToken: string; email: string; name: string | null }>('POST', '/auth/google', request);
        assert.equal(signup.status, 200);
        assert.equal(signup.body.data?.signupRequired, true);
        assert.equal(signup.body.data?.email, profile.email);
        assert.equal(signup.body.data?.name, 'Pessoa Google');
        assert.equal(Object.hasOwn(signup.body.data ?? {}, 'token'), false, 'sem sessão antes do cadastro da empresa');
        profile = { ...profile, email: session.usuario.email };
        const entered = await call('POST', '/auth/google', request);
        assert.equal(entered.status, 200);
        assert.equal(entered.body.data?.usuario.id, session.usuario.id);
        await tx.update(users).set({ status: 'bloqueado' }).where(eq(users.id, session.usuario.id));
        assert.equal((await call('POST', '/auth/google', request)).status, 403);
      }, { readGoogleProfile: async () => profile });
    });
  });

  test('cadastro pelo Google por HTTP: o passe cria a empresa sem senha e não serve duas vezes', async () => {
    await withRollback(async (tx) => {
      const profile: GoogleProfile = { email: uniqueEmail('google-signup'), googleId: 'google-signup-id', name: 'Dona Google' };
      await withAuthApi(tx, async (call) => {
        const request = { code: 'simulated-code', redirect_uri: 'http://localhost:5173/index.html' };
        const signup = await call<{ signupToken: string }>('POST', '/auth/google', request);
        const signupToken = signup.body.data?.signupToken ?? '';
        const company = { documento: testCnpj(207), razao_social: 'HTTP Google 207 Ltda' };

        assert.equal((await call('POST', '/auth/google/register', company)).status, 400, 'sem o passe');
        const forged = await call('POST', '/auth/google/register', { ...company, signupToken: `${signupToken}x` });
        assert.equal(forged.status, 401);
        assert.match(forged.body.message ?? '', /cadastro pelo Google expirou/);
        const sessionToken = (await register(call, 208)).token;
        assert.equal((await call('POST', '/auth/google/register', { ...company, signupToken: sessionToken })).status, 401, 'a sessão não vale como passe');

        const created = await call('POST', '/auth/google/register', { ...company, signupToken });
        assert.equal(created.status, 201);
        assert.equal(created.body.data?.usuario.email, profile.email);
        assert.equal(created.body.data?.usuario.nome, 'Dona Google');
        assert.equal(created.body.data?.usuario.tipo, 'titular');
        const [stored] = await tx.select({ password: users.password, googleId: users.googleId }).from(users).where(eq(users.id, created.body.data!.usuario.id));
        assert.deepEqual(stored, { password: null, googleId: 'google-signup-id' });

        const again = await call('POST', '/auth/google/register', { documento: testCnpj(209), razao_social: 'Outra Ltda', signupToken });
        assert.equal(again.status, 400);
        assert.match(again.body.message ?? '', /e-mail já está cadastrado/);
        assert.equal((await call('POST', '/auth/login', { email: profile.email, senha: PASSWORD })).status, 401, 'sem senha, só o Google');
        const entered = await call('POST', '/auth/google', request);
        assert.equal(entered.body.data?.usuario.id, created.body.data?.usuario.id);
      }, { readGoogleProfile: async () => profile });
    });
  });

  test('login bloqueia a sexta tentativa e não mistura a identidade de outro e-mail', async () => {
    await withRollback(async (tx) => {
      await withAuthApi(tx, async (call) => {
        const email = uniqueEmail('rate-limit');
        for (let attempt = 0; attempt < 5; attempt++) {
          assert.equal((await call('POST', '/auth/login', { email: email, senha: PASSWORD })).status, 401);
        }
        assert.equal((await call('POST', '/auth/login', { email: email.toUpperCase(), senha: PASSWORD })).status, 429);
        assert.equal((await call('POST', '/auth/login', { email: uniqueEmail('other-rate-limit'), senha: PASSWORD })).status, 401);
      });
    });
  });
});
