// Entrada em Licitações: e-mail e senha, ou conta Google. Devolve o usuário que entrou ou lança o motivo da recusa
// como RequestInputError (a mensagem e o status que a tela mostra). O login é só por e-mail (plano
// .plans/entrada-em-licitacoes.md, entrega C): o CPF e o CNPJ não abrem mais acesso.
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { users } from '../db/identity';
import { RequestInputError } from '../utils/requestInput';
import { untimedRead, type MeasureRead } from '../utils/serverTiming';
import { blockedAccessMessage } from './authMessages';
import type { GoogleProfile } from './googleAuth';

/** Forma mínima de e-mail: o campo do login não aceita mais CPF nem CNPJ. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const EMAIL_LOGIN_REQUIRED = 'Entre com o e-mail cadastrado.';
export const EMAIL_NOT_FOUND = 'E-mail não cadastrado';
export const WRONG_PASSWORD = 'Senha incorreta';
export const GOOGLE_ONLY_ACCOUNT = 'Esta conta entra pelo Google. Use "Continuar com Google" ou crie uma senha em "Esqueci a senha".';

type UserRow = typeof users.$inferSelect;
export type SignedInUser = Pick<UserRow, 'id' | 'name' | 'lastName' | 'email' | 'document' | 'type' | 'status' | 'passwordVersion'>;

/** Resultado do Google: entrou, ou o e-mail ainda não tem conta e a pessoa segue para o cadastro da empresa. */
export type GoogleSignIn =
  | { kind: 'signedIn'; user: SignedInUser }
  | { kind: 'signupRequired'; profile: GoogleProfile };

function signedInUser(user: UserRow): SignedInUser {
  return {
    id: user.id,
    name: user.name,
    lastName: user.lastName,
    email: user.email,
    document: user.document,
    type: user.type,
    status: user.status,
    passwordVersion: user.passwordVersion,
  };
}

export function normalizeLoginEmail(identifier: string): string {
  const email = identifier.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw new RequestInputError(EMAIL_LOGIN_REQUIRED);
  }
  return email;
}

/**
 * Entra com o e-mail e a senha: 400 para o que não é e-mail, 401 para quem não existe, erra a senha ou só entra pelo
 * Google, 403 para a conta bloqueada ou desativada.
 */
export async function signInWithPassword(db: TendersDb, identifier: string, password: string, measure: MeasureRead = untimedRead): Promise<SignedInUser> {
  const email = normalizeLoginEmail(identifier);
  const [user] = await measure('identity', () => db.select().from(users).where(eq(users.email, email)).limit(1));
  if (!user) {
    throw new RequestInputError(EMAIL_NOT_FOUND, 401);
  }
  if (user.password === null) {
    throw new RequestInputError(GOOGLE_ONLY_ACCOUNT, 401);
  }
  const storedPassword = user.password;
  if (!(await measure('password', () => bcrypt.compare(password, storedPassword)))) {
    throw new RequestInputError(WRONG_PASSWORD, 401);
  }
  // O status só aparece para quem sabe a senha.
  const blockedMessage = blockedAccessMessage(user.status);
  if (blockedMessage) {
    throw new RequestInputError(blockedMessage, 403);
  }
  return signedInUser(user);
}

/** Entra com o Google. E-mail sem conta segue para o cadastro da empresa (o Google não conhece o CNPJ). */
export async function signInWithGoogle(db: TendersDb, profile: GoogleProfile): Promise<GoogleSignIn> {
  const [user] = await db.select().from(users).where(eq(users.email, profile.email)).limit(1);
  if (!user) {
    return { kind: 'signupRequired', profile };
  }
  const blockedMessage = blockedAccessMessage(user.status);
  if (blockedMessage) {
    throw new RequestInputError(blockedMessage, 403);
  }
  if (!user.googleId && profile.googleId) {
    await db.update(users).set({ googleId: profile.googleId }).where(eq(users.id, user.id));
  }
  return { kind: 'signedIn', user: signedInUser(user) };
}
