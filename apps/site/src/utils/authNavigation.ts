import type { SiteSolution } from '../brand';

export const LOGIN_REQUEST_PARAM = 'entrar';
export const FINANCE_LOGIN_ADDRESS = `/financas/?${LOGIN_REQUEST_PARAM}=1`;
export const TENDERS_LOGIN_ADDRESS = `/licitacoes/?${LOGIN_REQUEST_PARAM}=1`;
export const GOOGLE_RETURN_PATH = '/index.html';

const GOOGLE_STATE_BY_SOLUTION: Record<SiteSolution, string> = {
  finance: 'google-oauth:finance',
  tenders: 'google-oauth:tenders',
};

const GOOGLE_ATTEMPT_KEY = 'site.googleLoginAttempt';
const GOOGLE_ATTEMPT_TTL_MS = 10 * 60_000;

export function solutionFromGoogleState(state: string | null): SiteSolution | null {
  // Identifica o formulário, inclusive para recusar um retorno de um build anterior.
  if (state === GOOGLE_STATE_BY_SOLUTION.finance || state?.startsWith(`${GOOGLE_STATE_BY_SOLUTION.finance}:`)) return 'finance';
  if (state === GOOGLE_STATE_BY_SOLUTION.tenders || state?.startsWith(`${GOOGLE_STATE_BY_SOLUTION.tenders}:`)) return 'tenders';
  return null;
}

function readGoogleAttempt(storage: Storage) {
  const value = storage.getItem(GOOGLE_ATTEMPT_KEY);
  if (!value) return null;
  try {
    const attempt = JSON.parse(value) as { state?: unknown; expiresAt?: unknown } | null;
    return typeof attempt?.state === 'string' && typeof attempt.expiresAt === 'number'
      ? { state: attempt.state, expiresAt: attempt.expiresAt }
      : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function googleReturnSolution(state: string | null, storage?: Storage): SiteSolution | null {
  return solutionFromGoogleState(state) ?? solutionFromGoogleState(readGoogleAttempt(storage ?? sessionStorage)?.state ?? null);
}

/** Read and remove callback parameters before mounting the public site or its analytics. */
export function takeGoogleCallback({ location, history }: Pick<Window, 'location' | 'history'>) {
  const url = new URL(location.href);
  if (url.pathname !== GOOGLE_RETURN_PATH) return null;

  const params = url.searchParams;
  const state = params.get('state');
  if (!params.has('code') && !params.has('error') && !solutionFromGoogleState(state)) return null;

  const callback = {
    state,
    code: params.get('code'),
    error: params.get('error'),
    redirectUri: url.origin + GOOGLE_RETURN_PATH,
  };
  url.search = '';
  url.hash = '';
  history.replaceState(history.state, '', url);
  return callback;
}

export function consumeGoogleAttempt(solution: SiteSolution, state: string | null, storage = sessionStorage, now = Date.now()): boolean {
  const attempt = readGoogleAttempt(storage);
  if (!attempt || attempt.state !== state || solutionFromGoogleState(state) !== solution) return false;
  storage.removeItem(GOOGLE_ATTEMPT_KEY);
  return attempt.expiresAt > now;
}

export function googleOAuthUrl(solution: SiteSolution, redirectUri: string, clientId: string, storage = sessionStorage, now = Date.now()): string {
  const state = `${GOOGLE_STATE_BY_SOLUTION[solution]}:${crypto.randomUUID()}`;
  storage.setItem(GOOGLE_ATTEMPT_KEY, JSON.stringify({ state, expiresAt: now + GOOGLE_ATTEMPT_TTL_MS }));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'offline',
    prompt: 'select_account',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Só a primeira entrada de uma empresa nova abre o cadastro da empresa. */
export function companyProfileDestination(destination: string): string {
  const url = new URL(destination, 'https://internal.invalid');
  url.searchParams.set('config', 'perfil');
  return url.pathname + url.search + url.hash;
}

export function destinationAfterAuth(solution: SiteSolution, loginOrigin: string | null): string {
  if (solution === 'finance') return loginOrigin === 'assistant' ? '/assistant.html' : '/app.html';

  const base = '/licitacoes/app';
  const defaultDestination = base + '/buscar';
  if (!loginOrigin?.startsWith('/') || loginOrigin.startsWith('//') || /[\\\s]/.test(loginOrigin)) return defaultDestination;
  const url = new URL(loginOrigin, 'https://internal.invalid');
  if (url.origin !== 'https://internal.invalid' || (url.pathname !== base && !url.pathname.startsWith(`${base}/`))) return defaultDestination;
  try {
    const segments = decodeURIComponent(url.pathname).split('/');
    if (segments.some((segment) => segment === '.' || segment === '..' || segment.includes('\\'))) return defaultDestination;
  } catch (error) {
    if (error instanceof URIError) return defaultDestination;
    throw error;
  }
  return url.pathname + url.search + url.hash;
}
