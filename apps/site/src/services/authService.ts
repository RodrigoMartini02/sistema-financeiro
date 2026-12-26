import type { StoredSessionUser } from '@ui/auth/session';
import type { SiteSolution } from '../brand';
import { consumeGoogleAttempt, googleReturnSolution, takeGoogleCallback } from '../utils/authNavigation';

interface SessionPayload {
  token: string;
  usuario: StoredSessionUser;
}

/** E-mail do Google sem conta em Licitações: o passe assinado (15 min) leva ao cadastro da empresa, sem senha. */
export interface GoogleSignup {
  signupToken: string;
  email: string;
  name: string | null;
}

interface GoogleSignupPayload extends GoogleSignup {
  signupRequired: true;
}

type GoogleLoginPayload = SessionPayload | GoogleSignupPayload;

type GoogleLoginResult = { session: SessionPayload } | { signup: GoogleSignup } | { error: string };

export type GoogleCompanyRegistrationInput = Omit<CompanyRegistrationInput, 'email' | 'senha'>;

function isGoogleSignup(payload: GoogleLoginPayload): payload is GoogleSignupPayload {
  return 'signupRequired' in payload && payload.signupRequired === true;
}

export interface GoogleLoginReturn {
  solution: SiteSolution;
  completion: Promise<GoogleLoginResult>;
}

interface AuthEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
}

export interface PersonalRegistrationInput {
  nome: string;
  sobrenome?: string;
  documento: string;
  email: string;
  senha: string;
  telefone?: string;
  dataNascimento?: string;
}

export interface CompanyRegistrationInput {
  documento: string;
  razaoSocial: string;
  ownerName?: string;
  nomeFantasia?: string;
  enquadramento?: string;
  dataAbertura?: string;
  email: string;
  senha: string;
}

export interface RegistrationCompanyDetails {
  legalName: string;
  tradeName: string | null;
  openingDate: string | null;
}

export function resolveAuthApiBase(solution: SiteSolution, { hostname, port }: Pick<Location, 'hostname' | 'port'>, configuredBase?: string): string {
  const base = configuredBase?.trim().replace(/\/+$/, '');
  if (base) return base;
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
    return solution === 'tenders'
      ? 'https://fingerence-licitacoes-api.onrender.com/api'
      : 'https://sistema-financeiro-backend-o199.onrender.com/api';
  }
  return port === '5173' ? '/api' : `http://localhost:${solution === 'tenders' ? 3011 : 3010}/api`;
}

function authApiBase(solution: SiteSolution, configuredBase?: string): string {
  return resolveAuthApiBase(solution, window.location, configuredBase ?? (solution === 'tenders'
    ? import.meta.env?.VITE_TENDERS_API_URL
    : import.meta.env?.VITE_FINANCE_API_URL));
}

/** Login e recuperação são públicos: não enviam token nem alteram outra sessão ao receber 401. */
async function postAuth<T>(
  solution: SiteSolution,
  action: string,
  body: object,
  configuredBase?: string,
  options?: Pick<RequestInit, 'signal' | 'credentials'>,
): Promise<T> {
  const prefix = solution === 'tenders' ? '/tenders/auth' : '/auth';
  const isSignIn = action === 'login' || action === 'google';
  const signal = isSignIn ? AbortSignal.timeout(20_000) : options?.signal;
  try {
    const response = await fetch(`${authApiBase(solution, configuredBase)}${prefix}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...options,
      ...(signal ? { signal } : {}),
    }).catch((error: unknown) => {
      if (signal?.aborted || !(error instanceof TypeError)) throw error;
      throw new Error('Não foi possível falar com o servidor. Tente novamente.');
    });
    if (isSignIn) performance.mark('site-auth-response');
    const payload = await response.json().catch(() => {
      signal?.throwIfAborted();
      throw new Error('Não foi possível ler a resposta do servidor. Tente de novo em instantes.');
    }) as AuthEnvelope<T>;
    if (!response.ok || payload.success === false) {
      throw new Error(payload.message ?? 'Não foi possível concluir a requisição');
    }
    return (payload.data ?? payload) as T;
  } catch (error) {
    if (isSignIn && signal?.aborted) {
      throw new Error('A autenticação demorou mais que o esperado. Tente entrar novamente.');
    }
    throw error;
  }
}

/** Start the request once per document, outside React effects. The caller owns navigation. */
export function startGoogleLoginReturn(): GoogleLoginReturn | null {
  const callback = takeGoogleCallback(window);
  if (!callback) return null;
  let solution: SiteSolution | null;
  try {
    solution = googleReturnSolution(callback.state);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'SecurityError') return null;
    throw error;
  }
  if (!solution) return null;

  return { solution, completion: finishGoogleLogin(solution, callback) };
}

async function finishGoogleLogin(
  solution: SiteSolution,
  { state, code, error, redirectUri }: NonNullable<ReturnType<typeof takeGoogleCallback>>,
): Promise<GoogleLoginResult> {
  try {
    if (!consumeGoogleAttempt(solution, state)) {
      return { error: 'Este retorno do Google não é mais válido. Comece a entrada novamente.' };
    }
    if (error === 'access_denied') {
      return { error: 'A entrada com Google foi cancelada. Tente de novo quando quiser.' };
    }
    if (error !== null || !code) {
      return { error: 'Não foi possível concluir a entrada com Google. Tente novamente.' };
    }
    performance.mark('site-google-return');
    const payload = await createAuthAdapter(solution).googleLogin(code, redirectUri);
    if (isGoogleSignup(payload)) {
      return { signup: { signupToken: payload.signupToken, email: payload.email, name: payload.name } };
    }
    return { session: payload };
  } catch (error) {
    return { error: error instanceof Error && !(error instanceof DOMException)
      ? error.message
      : 'Não foi possível entrar com Google. Tente novamente.' };
  }
}

export function lookupRegistrationCompany(documento: string, signal: AbortSignal) {
  return postAuth<RegistrationCompanyDetails>('tenders', 'company-lookup', { documento }, undefined, { signal, credentials: 'omit' });
}

/** Cada formulário usa o mesmo contrato visual com as rotas da sua solução. */
export function createAuthAdapter(solution: SiteSolution, configuredBase?: string) {
  const post = <T>(action: string, body: object) => postAuth<T>(solution, action, body, configuredBase);
  return {
    // Licitações entra só pelo e-mail; Finanças ainda aceita CPF, CNPJ ou e-mail no mesmo campo.
    login: (identifier: string, password: string) => post<SessionPayload>('login', solution === 'tenders'
      ? { email: identifier, senha: password }
      : { documento: identifier, senha: password }),
    registerPersonal: (input: PersonalRegistrationInput) => {
      if (solution === 'tenders') {
        return Promise.reject<SessionPayload>(new Error('O cadastro de Licitações é feito com CNPJ.'));
      }
      return post<SessionPayload>('register', {
        nome: input.nome,
        sobrenome: input.sobrenome || undefined,
        documento: input.documento,
        email: input.email,
        senha: input.senha,
        telefone: input.telefone || undefined,
        data_nascimento: input.dataNascimento || undefined,
      });
    },
    registerCompany: (input: CompanyRegistrationInput) => post<SessionPayload>('register', {
      documento: input.documento,
      razao_social: input.razaoSocial,
      nome_responsavel: solution === 'tenders' ? input.ownerName?.trim() || undefined : undefined,
      nome_fantasia: input.nomeFantasia || undefined,
      // Licitações não recebe o enquadramento: porte e tipo jurídico vêm da consulta do CNPJ no Perfil da empresa.
      enquadramento: solution === 'tenders' ? undefined : input.enquadramento || undefined,
      data_abertura: input.dataAbertura || undefined,
      email: input.email,
      senha: input.senha,
    }),
    googleLogin: (code: string, redirectUri: string) => post<GoogleLoginPayload>('google', { code, redirect_uri: redirectUri }),
    registerCompanyWithGoogle: (signupToken: string, input: GoogleCompanyRegistrationInput) => {
      if (solution !== 'tenders') {
        return Promise.reject<SessionPayload>(new Error('O cadastro pelo Google é só de Licitações.'));
      }
      return post<SessionPayload>('google/register', {
        signupToken,
        documento: input.documento,
        razao_social: input.razaoSocial,
        nome_responsavel: input.ownerName?.trim() || undefined,
        nome_fantasia: input.nomeFantasia || undefined,
        data_abertura: input.dataAbertura || undefined,
      });
    },
    forgotPassword: (email: string) => post<{ success: boolean; message: string }>('forgot-password', { email }),
    verifyRecoveryCode: (email: string, code: string) => post<{ success: boolean }>('verify-recovery-code', { email, codigo: code }),
    resetPassword: (email: string, code: string, password: string) => post<{ success: boolean }>('reset-password', {
      email,
      codigo: code,
      nova_senha: password,
    }),
  };
}
