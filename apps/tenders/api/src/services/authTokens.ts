import jwt from 'jsonwebtoken';

// Token de sessão de Licitações. Segredo próprio (TENDERS_JWT_SECRET) e público próprio (`aud`): um token de
// Finanças não vale aqui, e o de Licitações não vale em Finanças, mesmo que alguém repita o segredo por engano.

export const TENDERS_TOKEN_AUDIENCE = 'licitacoes';
/** Passe do cadastro pelo Google: público próprio, para nunca valer como sessão (e a sessão nunca valer como passe). */
export const GOOGLE_SIGNUP_TOKEN_AUDIENCE = 'licitacoes-cadastro-google';
const GOOGLE_SIGNUP_TOKEN_VALIDITY = '15m';
const MIN_SECRET_LENGTH = 32;
const DEFAULT_EXPIRES_IN = '7d';

export interface TendersAuthConfig {
  jwtSecret: string;
  /** Validade do token, no formato do jsonwebtoken (`7d`, `12h`, segundos). */
  jwtExpiresIn: string;
}

export interface TokenUser {
  id: number;
  document: string | null;
  type: 'membro' | 'titular' | 'admin';
  passwordVersion: number;
}

/** Identidade e versão da senha. O status e o tipo válidos são lidos no banco a cada pedido. */
export interface TendersTokenPayload {
  id: number;
  documento: string | null;
  tipo: TokenUser['type'];
  passwordVersion: number;
  authenticatedAt: number | null;
}

/** Lê o segredo e a validade do ambiente; sem o segredo, ou com um curto demais, o servidor não sobe. */
export function readTendersAuthConfig(env: NodeJS.ProcessEnv): TendersAuthConfig {
  const jwtSecret = env['TENDERS_JWT_SECRET'];
  if (!jwtSecret) {
    throw new Error('TENDERS_JWT_SECRET is not set');
  }
  if (jwtSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(`TENDERS_JWT_SECRET must have at least ${MIN_SECRET_LENGTH} characters`);
  }
  return { jwtSecret, jwtExpiresIn: env['JWT_EXPIRES_IN'] ?? DEFAULT_EXPIRES_IN };
}

export function signTendersToken(user: TokenUser, config: TendersAuthConfig, authenticatedAt?: number): string {
  const payload = {
    id: user.id, documento: user.document, tipo: user.type, passwordVersion: user.passwordVersion,
    ...(authenticatedAt === undefined ? {} : { iat: authenticatedAt }),
  };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    audience: TENDERS_TOKEN_AUDIENCE,
  });
}

/** Confere assinatura, validade e público; lança o erro do jsonwebtoken quando não vale. */
export function verifyTendersToken(token: string, config: Pick<TendersAuthConfig, 'jwtSecret'>): TendersTokenPayload {
  const decoded = jwt.verify(token, config.jwtSecret, { audience: TENDERS_TOKEN_AUDIENCE, algorithms: ['HS256'] });
  if (typeof decoded === 'string' || !Number.isSafeInteger(decoded['id']) || decoded['id'] <= 0) {
    throw new jwt.JsonWebTokenError('invalid token payload');
  }
  const passwordVersion = decoded['passwordVersion'] === undefined ? 0 : decoded['passwordVersion'];
  if (typeof passwordVersion !== 'number' || !Number.isSafeInteger(passwordVersion) || passwordVersion < 0) {
    throw new jwt.JsonWebTokenError('invalid password version');
  }
  const authenticatedAt = typeof decoded.iat === 'number' && Number.isSafeInteger(decoded.iat) && decoded.iat > 0
    ? decoded.iat : null;
  return { ...decoded, passwordVersion, authenticatedAt } as unknown as TendersTokenPayload;
}

/** Quem voltou do Google sem conta: o e-mail confirmado pelo Google, o id e o nome, assinados por 15 minutos. */
export interface GoogleSignupClaims {
  email: string;
  googleId: string | null;
  name: string | null;
}

export function signGoogleSignupToken(claims: GoogleSignupClaims, config: Pick<TendersAuthConfig, 'jwtSecret'>): string {
  const payload = { email: claims.email, googleId: claims.googleId, name: claims.name };
  return jwt.sign(payload, config.jwtSecret, { expiresIn: GOOGLE_SIGNUP_TOKEN_VALIDITY, audience: GOOGLE_SIGNUP_TOKEN_AUDIENCE });
}

const optionalText = (value: unknown): value is string | null => value === null || typeof value === 'string';

/** Confere assinatura, validade e público do passe; lança o erro do jsonwebtoken quando não vale. */
export function verifyGoogleSignupToken(token: string, config: Pick<TendersAuthConfig, 'jwtSecret'>): GoogleSignupClaims {
  const decoded = jwt.verify(token, config.jwtSecret, { audience: GOOGLE_SIGNUP_TOKEN_AUDIENCE, algorithms: ['HS256'] });
  if (typeof decoded === 'string' || typeof decoded['email'] !== 'string' || !decoded['email'].includes('@')
    || !optionalText(decoded['googleId']) || !optionalText(decoded['name'])) {
    throw new jwt.JsonWebTokenError('invalid signup token payload');
  }
  return { email: decoded['email'], googleId: decoded['googleId'], name: decoded['name'] };
}
