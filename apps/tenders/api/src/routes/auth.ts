import { Router, type RequestHandler } from 'express';
import { body } from 'express-validator';
import { eq } from 'drizzle-orm';
import { users } from '../db/identity';
import { createTendersAuthenticate, requireTendersAdmin } from '../middleware/authenticate';
import { authRateLimiter, isValidCnpj, validate } from '../middleware/validation';
import jwt from 'jsonwebtoken';
import { signGoogleSignupToken, signTendersToken, verifyGoogleSignupToken } from '../services/authTokens';
import { readCompanyAccountInput } from '../services/companyAccountInput';
import { CompanyLookupUnavailableError, CompanyNotFoundError, type CompanyLookupSource } from '../services/companyLookup';
import { signInWithGoogle, signInWithPassword, type SignedInUser } from '../services/login';
import { issueRecoveryCode, resetPasswordWithCode, verifyRecoveryCode } from '../services/passwordRecovery';
import { registerCompany, registerCompanyWithGoogle } from '../services/registration';
import { RequestInputError, readRecord } from '../utils/requestInput';
import { logAuthFailure } from '../utils/authLogging';
import { authRoute } from './authHandler';
import { tenderTiming } from '../utils/serverTiming';
import type { TendersAuthDeps } from './deps';

const MIN_PASSWORD_LENGTH = 8;
const GOOGLE_SIGNUP_EXPIRED = 'O cadastro pelo Google expirou. Clique em "Continuar com Google" de novo.';

/** Corpo da resposta de quem entrou: o token e os dados que o app guarda na sessão. */
function sessionBody(user: SignedInUser, token: string) {
  return {
    token,
    usuario: {
      id: user.id,
      nome: user.name,
      sobrenome: user.lastName,
      email: user.email,
      documento: user.document,
      tipo: user.type,
      status: user.status,
    },
  };
}

/**
 * Acesso a Licitações, com o banco, o segredo e o token do módulo (nada de Finanças). O server.ts monta:
 * - `authRoutes` em /api/tenders/auth, público: login, cadastro da empresa, recuperação de senha e Google;
 * - `authenticate` e `requireAdmin` na frente das demais rotas do módulo.
 */
export function createTendersAuth(deps: TendersAuthDeps, companyLookup: CompanyLookupSource): {
  authRoutes: Router;
  authenticate: RequestHandler;
  requireAdmin: RequestHandler;
} {
  const authRoutes = Router();

  authRoutes.post(
    '/company-lookup',
    authRateLimiter(null, { windowMs: 60_000, maxAttempts: 60, blockMs: 60_000 }),
    authRoute('company-lookup', 'Não foi possível consultar o CNPJ agora.', async (req, res) => {
      const { documento } = readRecord(req.body, 'Informe um CNPJ válido.');
      if (typeof documento !== 'string' || !/^\d{14}$/.test(documento) || !isValidCnpj(documento)) {
        throw new RequestInputError('Informe um CNPJ válido.');
      }
      try {
        const { legalName, tradeName, openingDate } = await companyLookup.lookup(documento);
        res.json({ success: true, data: { legalName, tradeName, openingDate } });
      } catch (error) {
        if (error instanceof CompanyNotFoundError) {
          throw new RequestInputError('CNPJ não encontrado na fonte cadastral.', 404);
        }
        if (error instanceof CompanyLookupUnavailableError) {
          throw new RequestInputError('A consulta cadastral está indisponível.', 503);
        }
        throw error;
      }
    }),
  );

  // POST /api/tenders/auth/login { email, senha }: só o e-mail abre o acesso (o CPF e o CNPJ, não).
  authRoutes.post(
    '/login',
    [
      authRateLimiter('email'),
      body('email').isString().notEmpty().withMessage('Informe o e-mail'),
      body('senha').isString().notEmpty().withMessage('Informe a senha'),
      validate,
    ],
    authRoute('login', 'Não foi possível entrar agora. Tente de novo em instantes.', async (req, res) => {
      const timing = tenderTiming(req);
      const user = await signInWithPassword(deps.db, req.body.email, req.body.senha, timing.measure);
      const token = signTendersToken(user, deps.config);
      res.set('Server-Timing', timing.header('login')).json({ success: true, message: 'Login successful', data: sessionBody(user, token) });
    }),
  );

  // POST /api/tenders/auth/register { razao_social, nome_fantasia?, documento, data_abertura?, nome_responsavel?, email, senha }
  authRoutes.post(
    '/register',
    [
      body('email').isEmail().withMessage('E-mail inválido'),
      body('senha').isString().isLength({ min: MIN_PASSWORD_LENGTH }).withMessage(`A senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres`),
      body('nome_responsavel').optional().isString().withMessage('Informe o nome completo do responsável pela conta')
        .bail().trim().isLength({ min: 1, max: 255 })
        .withMessage('Informe o nome completo do responsável pela conta'),
      validate,
    ],
    authRoute('registration', 'Não foi possível concluir o cadastro agora.', async (req, res) => {
      const company = readCompanyAccountInput(req.body);
      const { user } = await registerCompany(deps.db, {
        email: req.body.email, password: req.body.senha, company, ownerName: req.body.nome_responsavel,
      }, deps.now(), companyLookup);
      const token = signTendersToken(user, deps.config);
      res.status(201).json({ success: true, message: 'User registered successfully', data: sessionBody(user, token) });
    }),
  );

  // POST /api/tenders/auth/forgot-password { email }: manda o código de 6 dígitos por e-mail.
  authRoutes.post(
    '/forgot-password',
    [authRateLimiter('email'), body('email').isEmail().withMessage('E-mail inválido'), validate],
    authRoute('forgot-password', 'Não foi possível pedir o código agora. Tente de novo em instantes.', async (req, res) => {
      const email = String(req.body.email).toLowerCase();
      const [user] = await deps.db.select({ id: users.id, name: users.name }).from(users).where(eq(users.email, email)).limit(1);
      if (!user) {
        throw new RequestInputError('E-mail não cadastrado. Confira o e-mail usado no cadastro.', 404);
      }

      const code = await issueRecoveryCode(deps.db, user.id, deps.now());
      try {
        await deps.sendRecoveryEmail({ to: email, name: user.name, code });
      } catch {
        logAuthFailure('recovery-email');
        res.status(502).json({ success: false, message: 'Não foi possível enviar o código agora. Tente de novo em instantes.' });
        return;
      }
      res.json({ success: true, message: 'Código enviado. Se não chegar em alguns minutos, confira a caixa de spam.' });
    }),
  );

  // POST /api/tenders/auth/verify-recovery-code { email, codigo }
  authRoutes.post(
    '/verify-recovery-code',
    [body('email').isEmail().withMessage('E-mail inválido'), body('codigo').notEmpty().withMessage('Informe o código'), validate],
    authRoute('verify-recovery-code', 'Não foi possível conferir o código agora. Tente de novo em instantes.', async (req, res) => {
      await verifyRecoveryCode(deps.db, req.body.email, String(req.body.codigo));
      res.json({ success: true, message: 'Código confirmado.' });
    }),
  );

  // POST /api/tenders/auth/reset-password { email, codigo, nova_senha }
  authRoutes.post(
    '/reset-password',
    [
      body('email').isEmail().withMessage('E-mail inválido'),
      body('nova_senha').isString().isLength({ min: MIN_PASSWORD_LENGTH }).withMessage(`A senha precisa ter ao menos ${MIN_PASSWORD_LENGTH} caracteres`),
      body('codigo').notEmpty().withMessage('Informe o código'),
      validate,
    ],
    authRoute('reset-password', 'Não foi possível redefinir a senha agora. Tente de novo em instantes.', async (req, res) => {
      await resetPasswordWithCode(deps.db, { email: req.body.email, code: String(req.body.codigo), newPassword: req.body.nova_senha });
      res.json({ success: true, message: 'Senha redefinida.' });
    }),
  );

  // POST /api/tenders/auth/google { code, redirect_uri }: entra quem tem conta; e-mail sem conta recebe o passe de
  // cadastro (15 min) e segue para o formulário da empresa.
  authRoutes.post(
    '/google',
    authRoute('google', 'Não foi possível entrar com o Google agora. Tente de novo em instantes.', async (req, res) => {
      const timing = tenderTiming(req);
      const { code, redirect_uri: redirectUri } = readRecord(req.body, 'Pedido inválido');
      if (typeof code !== 'string' || code === '') {
        throw new RequestInputError('O Google não enviou a autorização. Tente entrar de novo.');
      }
      if (typeof redirectUri !== 'string' || redirectUri === '') {
        throw new RequestInputError('Endereço de retorno do Google ausente. Tente entrar de novo.');
      }
      const profile = await timing.measure('provider', () => deps.readGoogleProfile(code, redirectUri));
      const result = await timing.measure('identity', () => signInWithGoogle(deps.db, profile));
      res.set('Server-Timing', timing.header('login'));
      if (result.kind === 'signupRequired') {
        res.set('Cache-Control', 'no-store').json({
          success: true,
          data: { signupRequired: true, signupToken: signGoogleSignupToken(profile, deps.config), email: profile.email, name: profile.name },
        });
        return;
      }
      res.json({ success: true, data: sessionBody(result.user, signTendersToken(result.user, deps.config)) });
    }),
  );

  // POST /api/tenders/auth/google/register { signupToken, razao_social, nome_fantasia?, documento, data_abertura?, nome_responsavel? }
  authRoutes.post(
    '/google/register',
    [
      authRateLimiter(null, { windowMs: 15 * 60_000, maxAttempts: 10, blockMs: 15 * 60_000 }),
      body('signupToken').isString().notEmpty().withMessage(GOOGLE_SIGNUP_EXPIRED),
      body('nome_responsavel').optional().isString().withMessage('Informe o nome completo do responsável pela conta')
        .bail().trim().isLength({ min: 1, max: 255 })
        .withMessage('Informe o nome completo do responsável pela conta'),
      validate,
    ],
    authRoute('google-registration', 'Não foi possível concluir o cadastro agora.', async (req, res) => {
      let google;
      try {
        google = verifyGoogleSignupToken(req.body.signupToken, deps.config);
      } catch (error) {
        if (error instanceof jwt.JsonWebTokenError) throw new RequestInputError(GOOGLE_SIGNUP_EXPIRED, 401);
        throw error;
      }
      const company = readCompanyAccountInput(req.body);
      const { user } = await registerCompanyWithGoogle(deps.db, { google, company, ownerName: req.body.nome_responsavel }, deps.now(), companyLookup);
      res.status(201).json({ success: true, message: 'User registered successfully', data: sessionBody(user, signTendersToken(user, deps.config)) });
    }),
  );

  return {
    authRoutes,
    authenticate: createTendersAuthenticate(deps.db, deps.config),
    requireAdmin: requireTendersAdmin,
  };
}
