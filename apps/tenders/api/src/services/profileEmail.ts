import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq, gt, lt, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { passwordRecoveryCodes, profileEmailChanges, users } from '../db/identity';
import { isUniqueViolation } from '../utils/dbErrors';
import { RequestInputError } from '../utils/requestInput';
import { readProfile } from './profile';

export const PROFILE_EMAIL_VALIDITY_MINUTES = 15;
const MAX_ATTEMPTS = 5;
const EMAIL_IN_USE = 'Este e-mail já está cadastrado.';

export interface ProfileEmailScope {
  userId: number;
  accountId: number;
  passwordVersion: number;
}

const pendingFields = {
  requestId: profileEmailChanges.requestId,
  email: profileEmailChanges.newEmail,
  expiresAt: profileEmailChanges.expiresAt,
};

function pendingScope(scope: ProfileEmailScope) {
  return and(eq(profileEmailChanges.userId, scope.userId), eq(profileEmailChanges.accountId, scope.accountId));
}

function activeUser(scope: ProfileEmailScope) {
  return and(eq(users.id, scope.userId), eq(users.passwordVersion, scope.passwordVersion), eq(users.status, 'ativo'));
}

function codeDigest(secret: string, requestId: string, code: string): Buffer {
  return createHmac('sha256', secret).update(`tenders:profile-email:${requestId}:${code}`).digest();
}

export async function readPendingProfileEmail(db: TendersDb, scope: ProfileEmailScope, now: Date) {
  const [pending] = await db.select(pendingFields).from(profileEmailChanges).where(and(
    pendingScope(scope), eq(profileEmailChanges.passwordVersion, scope.passwordVersion),
    gt(profileEmailChanges.expiresAt, now.toISOString()), lt(profileEmailChanges.attempts, MAX_ATTEMPTS),
  )).limit(1);
  return pending ?? null;
}

export async function startProfileEmailChange(
  db: TendersDb, scope: ProfileEmailScope, input: { email: string; currentPassword: string }, secret: string, now: Date,
) {
  const [user] = await db.select({ email: users.email, name: users.name, password: users.password })
    .from(users).where(activeUser(scope)).limit(1);
  if (!user) throw new RequestInputError('Sessão inválida. Entre novamente.', 401);
  // A troca tira o vínculo com o Google: sem senha, a pessoa ficaria sem como entrar.
  if (user.password === null) throw new RequestInputError('Crie uma senha em Meus dados antes de trocar o e-mail.');
  if (!await bcrypt.compare(input.currentPassword, user.password)) throw new RequestInputError('Senha atual incorreta.');
  if (input.email === user.email.toLowerCase()) throw new RequestInputError('Informe um e-mail diferente do atual.');

  const [occupied] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1);
  if (occupied) throw new RequestInputError(EMAIL_IN_USE, 409);

  const requestId = randomUUID();
  const code = String(randomInt(100000, 1000000));
  const expiresAt = new Date(now.getTime() + PROFILE_EMAIL_VALIDITY_MINUTES * 60_000).toISOString();
  const values = {
    accountId: scope.accountId, passwordVersion: scope.passwordVersion, requestId,
    currentEmail: user.email, newEmail: input.email, expiresAt, attempts: 0,
    codeDigest: codeDigest(secret, requestId, code).toString('hex'),
  };
  await db.insert(profileEmailChanges).values({ userId: scope.userId, ...values })
    .onConflictDoUpdate({ target: profileEmailChanges.userId, set: values });

  return { pending: { requestId, email: input.email, expiresAt }, name: user.name, code };
}

export async function discardProfileEmailChange(db: TendersDb, scope: ProfileEmailScope, requestId: string): Promise<void> {
  await db.delete(profileEmailChanges).where(and(pendingScope(scope), eq(profileEmailChanges.requestId, requestId)));
}

export async function confirmProfileEmailChange(
  db: TendersDb, scope: ProfileEmailScope, input: { requestId: string; code: string }, secret: string, now: Date,
) {
  const change = await db.transaction(async (tx) => {
    // Keep each attempt and the final consumption serialized on the request row.
    const [pending] = await tx.select().from(profileEmailChanges)
      .where(and(pendingScope(scope), eq(profileEmailChanges.requestId, input.requestId)))
      .for('update');
    if (!pending) return { state: 'expired' } as const;
    if (pending.passwordVersion !== scope.passwordVersion || Date.parse(pending.expiresAt) <= now.getTime()) {
      await discardProfileEmailChange(tx, scope, pending.requestId);
      return { state: 'expired' } as const;
    }
    if (pending.attempts >= MAX_ATTEMPTS) return { state: 'locked' } as const;

    if (!timingSafeEqual(Buffer.from(pending.codeDigest, 'hex'), codeDigest(secret, pending.requestId, input.code))) {
      const attempts = pending.attempts + 1;
      await tx.update(profileEmailChanges).set({ attempts }).where(and(pendingScope(scope), eq(profileEmailChanges.requestId, pending.requestId)));
      return { state: attempts >= MAX_ATTEMPTS ? 'locked' : 'wrong' } as const;
    }

    // Same lock order as password changes and recovery: recovery before user.
    await tx.delete(passwordRecoveryCodes).where(eq(passwordRecoveryCodes.userId, scope.userId));
    const [user] = await tx.update(users).set({
      email: pending.newEmail, googleId: null, passwordVersion: sql`${users.passwordVersion} + 1`,
    }).where(and(activeUser(scope), eq(users.email, pending.currentEmail))).returning({
      id: users.id, type: users.type, document: users.document, passwordVersion: users.passwordVersion,
    });
    if (!user) throw new RequestInputError('Sessão inválida. Entre novamente.', 401);

    await discardProfileEmailChange(tx, scope, pending.requestId);
    return { state: 'confirmed', user, profile: await readProfile(tx, user.id), previousEmail: pending.currentEmail } as const;
  }).catch((error: unknown) => {
    if (isUniqueViolation(error)) throw new RequestInputError(EMAIL_IN_USE, 409);
    throw error;
  });

  if (change.state !== 'confirmed') {
    if (change.state === 'wrong') throw new RequestInputError('Código incorreto. Confira o e-mail e tente novamente.');
    if (change.state === 'locked') throw new RequestInputError('Limite de tentativas atingido. Peça um novo código.', 429);
    throw new RequestInputError('Código expirado ou substituído. Peça um novo código.', 410);
  }
  return change;
}
