import type { TendersDb } from '../collector/database';
import { isCompanyPartnerRole } from '../domains';
import type { TendersUser } from '../middleware/authenticate';
import { isUniqueViolation } from '../utils/dbErrors';
import { RequestInputError, readOptionalPositiveId, readRecord } from '../utils/requestInput';
import { readNewMemberInput, readProfileUpdateInput } from './memberInput';
import { readProfile, updateProfile, updateProfileWithPassword } from './profile';
import { createTeamMember, readTeamMember, updateTeamMember } from './team';
import { readPersonInput } from './vaultInput';
import { createPerson, findPersonForDependent, lockPeopleForAccount, updatePerson } from './vaultPeople';

export class DependentPasswordReauthenticationRequired extends RequestInputError {
  constructor() {
    super('Entre novamente para alterar a senha.', 403);
  }
}

type PersonalIdentity = { name: string; phone: string | null };

function identityChanges(person: PersonalIdentity, user: PersonalIdentity & { lastName: string | null }, sheet?: PersonalIdentity) {
  const nameAtOpen = (sheet?.name || [user.name, user.lastName].filter(Boolean).join(' ')).trim().replace(/\s+/g, ' ');
  const phoneAtOpen = (sheet?.phone || user.phone)?.trim() || null;
  return {
    ...(person.name === nameAtOpen ? {} : { name: person.name, lastName: null }),
    ...(person.phone === phoneAtOpen ? {} : { phone: person.phone }),
  };
}

export async function saveDependent(
  db: TendersDb,
  accountId: number,
  session: TendersUser,
  recentlyAuthenticated: boolean,
  body: unknown,
) {
  const record = readRecord(body, 'Dependente inválido.');
  const personId = readOptionalPositiveId(record['personId'], 'Ficha inválida.');
  const targetUserId = readOptionalPositiveId(record['userId'], 'Usuário inválido.', 2_147_483_647);
  const { userId: _userId, jobTitle: _jobTitle, ...person } = readPersonInput(record['person']);
  const { newPassword } = readProfileUpdateInput({ name: person.name, newPassword: record['password'] });

  try {
    return await db.transaction(async (tx) => {
      await lockPeopleForAccount(tx, accountId);
      const current = await findPersonForDependent(tx, accountId, personId, targetUserId, person.cpf);
      if (current?.userId != null && targetUserId !== undefined && targetUserId !== current.userId) {
        throw new RequestInputError('A ficha já está vinculada a outro usuário.', 409);
      }
      const userId = current?.userId ?? targetUserId;
      const owner = userId === session.id ? await readProfile(tx, session.id) : null;
      const member = userId !== undefined && !owner ? await readTeamMember(tx, accountId, userId) : null;
      if (!current && userId === undefined && !newPassword) {
        throw new RequestInputError('Informe a senha inicial do dependente.');
      }
      if (!owner && (member || newPassword) && !person.email) {
        throw new RequestInputError('Informe o e-mail de login do dependente.');
      }

      const changes = {
        ...person,
        email: owner?.email ?? person.email,
        roles: [
          ...person.roles.filter((role) => !isCompanyPartnerRole(role)),
          ...((current?.roles ?? []).filter(isCompanyPartnerRole)),
        ],
        ...(userId === undefined ? {} : { userId }),
      };
      if (!changes.roles.length) throw new RequestInputError('Escolha ao menos um papel para o dependente.');
      const sheet = current
        ? await updatePerson(tx, accountId, current.id, changes)
        : await createPerson(tx, { accountId, userId: session.id }, { ...changes, jobTitle: null });

      if (owner) {
        const updates = identityChanges(person, owner, current);
        if (!newPassword) {
          const profile = await updateProfile(tx, session.id, updates);
          return { person: sheet, accessCreated: false, profile };
        }
        if (!recentlyAuthenticated) throw new DependentPasswordReauthenticationRequired();
        const { profile, user } = await updateProfileWithPassword(tx, session, updates, newPassword);
        return { person: sheet, accessCreated: false, profile, tokenUser: user };
      }

      if (member) {
        await updateTeamMember(tx, accountId, member.userId, {
          ...identityChanges(person, member, current),
          email: person.email ?? undefined,
          ...(member.document ? {} : { document: person.cpf }),
          newPassword,
        });
        return { person: sheet, accessCreated: false };
      }

      if (newPassword !== undefined) {
        const input = readNewMemberInput({
          personId: sheet.id, name: person.name, email: person.email, password: newPassword,
          document: person.cpf, phone: person.phone,
        });
        const created = await createTeamMember(tx, accountId, session.id, input);
        return { person: { ...sheet, userId: created.userId }, accessCreated: true };
      }
      return { person: sheet, accessCreated: false };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new RequestInputError('O e-mail ou o CPF já está em uso.', 409);
    throw error;
  }
}
