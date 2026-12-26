import bcrypt from 'bcryptjs';
import { and, eq, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { passwordRecoveryCodes, users } from '../db/identity';
import type { TendersUser } from '../middleware/authenticate';
import { RequestInputError } from '../utils/requestInput';
import type { TokenUser } from './authTokens';
import type { ProfileUpdateInput } from './memberInput';

const PASSWORD_HASH_ROUNDS = 10;

/** O perfil como a API devolve: a chave da foto vira o link assinado (`photoUrl`) na rota. */
export interface ProfileView {
  userId: number;
  name: string;
  lastName: string | null;
  email: string;
  phone: string | null;
  photoUrl: string | null;
  inlinePasswordChangeAvailable: true;
  /** false para quem entrou só pelo Google: Meus dados oferece "Criar senha". */
  hasPassword: boolean;
}

export interface ProfileRecord extends Omit<ProfileView, 'photoUrl' | 'inlinePasswordChangeAvailable'> {
  photoKey: string | null;
}

export function toProfileView({ photoKey: _photoKey, ...record }: ProfileRecord, photoUrl: string | null): ProfileView {
  return { ...record, photoUrl, inlinePasswordChangeAvailable: true };
}

export async function readProfile(db: TendersDb, userId: number): Promise<ProfileRecord> {
  const [profile] = await db
    .select({
      userId: users.id,
      name: users.name,
      lastName: users.lastName,
      email: users.email,
      phone: users.phone,
      photoKey: users.photoKey,
      hasPassword: sql<boolean>`${users.password} is not null`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!profile) {
    throw new RequestInputError('Usuário não encontrado', 404);
  }
  return profile;
}

function profileColumns(input: ProfileUpdateInput) {
  return {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.lastName === undefined ? {} : { lastName: input.lastName }),
    ...(input.phone === undefined ? {} : { phone: input.phone }),
  };
}

/** Campo ausente mantém o valor gravado; sobrenome e telefone vazios limpam. */
export async function updateProfile(db: TendersDb, userId: number, input: ProfileUpdateInput): Promise<ProfileRecord> {
  const changes = profileColumns(input);
  if (Object.keys(changes).length > 0) {
    await db.update(users).set(changes).where(eq(users.id, userId));
  }
  return readProfile(db, userId);
}

export async function updateProfileWithPassword(
  db: TendersDb,
  session: Pick<TendersUser, 'id' | 'passwordVersion'>,
  input: ProfileUpdateInput,
  newPassword: string,
): Promise<{ profile: ProfileRecord; user: TokenUser }> {
  const activeCredential = and(
    eq(users.id, session.id),
    eq(users.status, 'ativo'),
    eq(users.passwordVersion, session.passwordVersion),
  );
  const [current] = await db.select({ password: users.password }).from(users).where(activeCredential).limit(1);
  if (!current) throw new RequestInputError('Sessão inválida. Entre novamente.', 401);
  if (current.password !== null && await bcrypt.compare(newPassword, current.password)) {
    throw new RequestInputError('A nova senha deve ser diferente da senha atual.');
  }

  const password = await bcrypt.hash(newPassword, PASSWORD_HASH_ROUNDS);
  return db.transaction(async (tx) => {
    // A recuperação também bloqueia o código antes de atualizar o usuário.
    await tx.delete(passwordRecoveryCodes).where(eq(passwordRecoveryCodes.userId, session.id));
    const [user] = await tx.update(users).set({
      ...profileColumns(input), password, passwordVersion: sql`${users.passwordVersion} + 1`,
    }).where(activeCredential).returning({
      id: users.id, document: users.document, type: users.type, passwordVersion: users.passwordVersion,
    });
    if (!user) throw new RequestInputError('Sessão inválida. Entre novamente.', 401);
    return { profile: await readProfile(tx, session.id), user };
  });
}
