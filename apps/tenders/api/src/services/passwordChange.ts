import bcrypt from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { passwordRecoveryCodes, users } from '../db/identity';
import { readRecord, RequestInputError } from '../utils/requestInput';
import type { TokenUser } from './authTokens';

const MIN_PASSWORD_LENGTH = 8;
const MAX_BCRYPT_BYTES = 72;
const PASSWORD_HASH_ROUNDS = 10;

interface PasswordChangeInput {
  currentPassword: string;
  newPassword: string;
}

export function readPasswordChangeInput(body: unknown): PasswordChangeInput {
  const { currentPassword, newPassword, confirmation } = readRecord(body, 'Pedido inválido');
  if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
    throw new RequestInputError('Informe a senha atual.');
  }
  if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new RequestInputError(`A nova senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
  if (Buffer.byteLength(newPassword, 'utf8') > MAX_BCRYPT_BYTES) {
    throw new RequestInputError('A nova senha é muito longa. Use uma senha mais curta.');
  }
  if (confirmation !== newPassword) {
    throw new RequestInputError('A confirmação deve ser igual à nova senha.');
  }
  return { currentPassword, newPassword };
}

export async function changeOwnPassword(db: TendersDb, userId: number, input: PasswordChangeInput): Promise<TokenUser> {
  const [current] = await db.select({
    password: users.password,
    passwordVersion: users.passwordVersion,
  }).from(users).where(and(eq(users.id, userId), eq(users.status, 'ativo'))).limit(1);
  if (!current) {
    throw new RequestInputError('Sessão inválida. Entre de novo.', 401);
  }
  if (!(await bcrypt.compare(input.currentPassword, current.password))) {
    throw new RequestInputError('A senha atual está incorreta.');
  }
  if (await bcrypt.compare(input.newPassword, current.password)) {
    throw new RequestInputError('A nova senha deve ser diferente da senha atual.');
  }
  const password = await bcrypt.hash(input.newPassword, PASSWORD_HASH_ROUNDS);

  return db.transaction(async (tx) => {
    // A recuperação também bloqueia primeiro o código. A troca e o descarte do código fazem parte da mesma transação.
    await tx.delete(passwordRecoveryCodes).where(eq(passwordRecoveryCodes.userId, userId));
    const [user] = await tx.update(users).set({
      password,
      passwordVersion: sql`${users.passwordVersion} + 1`,
    }).where(and(
      eq(users.id, userId),
      eq(users.status, 'ativo'),
      eq(users.passwordVersion, current.passwordVersion),
    )).returning({
      id: users.id, document: users.document, type: users.type, passwordVersion: users.passwordVersion,
    });
    if (!user) {
      throw new RequestInputError('O acesso mudou durante a operação. Entre novamente e tente de novo.', 409);
    }
    return user;
  });
}
