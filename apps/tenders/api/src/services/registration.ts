// Contas novas de Licitações: a empresa que se cadastra (titular, com o teste de 15 dias) e o admin da plataforma
// (criado pelo terminal, com cortesia). Os dois nascem iguais: um usuário, a conta da empresa como padrão e o
// módulo habilitado, tudo ou nada numa transação.
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { accounts, users } from '../db/identity';
import { isUniqueViolation } from '../utils/dbErrors';
import { RequestInputError } from '../utils/requestInput';
import { companyAccountColumns, type CompanyAccountInput } from './companyAccountInput';
import type { CompanyLookupSource } from './companyLookup';
import { lookupColumns } from './companyProfile';
import { findOwnLoginWithDocument } from './documentConflicts';
import type { GoogleSignupClaims } from './authTokens';
import type { SignedInUser } from './login';
import { startTenderTrial } from './subscription';
import { setAccountCourtesy } from './team';

const PASSWORD_HASH_ROUNDS = 10;
const EMAIL_IN_USE = 'Este e-mail já está cadastrado';
const DOCUMENT_IN_USE = 'Este CNPJ já está cadastrado';
const EMAIL_OR_DOCUMENT_IN_USE = 'Este e-mail ou CNPJ já está cadastrado';

export interface CompanyOwnerInput {
  email: string;
  password: string;
  company: CompanyAccountInput;
  ownerName?: string;
}

/** Cadastro pelo Google: o e-mail e o id vêm do passe assinado; a senha fica vazia até a pessoa criar uma. */
export interface GoogleCompanyOwnerInput {
  google: GoogleSignupClaims;
  company: CompanyAccountInput;
  ownerName?: string;
}

export interface CreatedCompanyOwner {
  user: SignedInUser;
  accountId: number;
}

interface NewCompanyOwner extends Omit<CompanyOwnerInput, 'password'> {
  /** null: conta criada pelo Google, sem senha (migration 0040). */
  password: string | null;
  googleId?: string | null;
  type: 'titular' | 'admin';
  lookupSource?: CompanyLookupSource;
  /** Como o módulo começa na conta: teste de 15 dias ou cortesia. */
  moduleAccess: 'trial' | 'courtesy';
}

/** Só o servidor fornece dados complementares. A edição explícita no formulário prevalece. */
export async function registrationColumns(company: CompanyAccountInput, now: Date, source?: CompanyLookupSource) {
  const submitted = companyAccountColumns(company);
  if (!source) return submitted;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const lookup = await Promise.race([
      source.lookup(company.document),
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 4500); }),
    ]);
    if (!lookup) return submitted;
    return {
      ...lookupColumns(lookup), ...submitted,
      tradeName: company.tradeName ?? lookup.tradeName,
      openingDate: company.openingDate ?? lookup.openingDate,
      name: (company.tradeName ?? lookup.tradeName ?? company.legalName).slice(0, 100),
      lookedUpAt: now.toISOString(),
    };
  } catch {
    return submitted;
  } finally {
    clearTimeout(timeout);
  }
}

async function createCompanyOwner(db: TendersDb, input: NewCompanyOwner, now: Date): Promise<CreatedCompanyOwner> {
  const email = input.email.toLowerCase();

  const [emailInUse] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (emailInUse) {
    throw new RequestInputError(EMAIL_IN_USE);
  }
  // Só outro acesso próprio impede: um login de dependente com o mesmo documento é outro login, criado por um titular.
  if (await findOwnLoginWithDocument(db, input.company.document)) {
    throw new RequestInputError(DOCUMENT_IN_USE);
  }

  const [passwordHash, columns] = await Promise.all([
    input.password === null ? null : bcrypt.hash(input.password, PASSWORD_HASH_ROUNDS),
    registrationColumns(input.company, now, input.lookupSource),
  ]);

  try {
    return await db.transaction(async (transaction) => {
      // Clientes antigos e o cadastro administrativo ainda enviam somente os dados da empresa.
      const [user] = await transaction
        .insert(users)
        .values({
          name: input.ownerName ?? input.company.displayName,
          email,
          document: input.company.document,
          password: passwordHash,
          googleId: input.googleId ?? null,
          type: input.type,
          status: 'ativo',
        })
        .returning({
          id: users.id,
          name: users.name,
          lastName: users.lastName,
          email: users.email,
          document: users.document,
          type: users.type,
          status: users.status,
          passwordVersion: users.passwordVersion,
        });
      if (!user) {
        throw new Error('Insert of the company owner returned no row');
      }

      const [account] = await transaction
        .insert(accounts)
        .values({ userId: user.id, ...columns, active: true, isDefault: true })
        .returning({ id: accounts.id });
      if (!account) {
        throw new Error('Insert of the company account returned no row');
      }

      if (input.moduleAccess === 'trial') {
        await startTenderTrial(transaction, account.id, user.id, now);
      } else {
        await setAccountCourtesy(transaction, user.id, account.id, true, now);
      }

      return { user, accountId: account.id };
    });
  } catch (error) {
    // Dois cadastros iguais ao mesmo tempo passam pelas conferências acima; o índice único barra o segundo.
    if (isUniqueViolation(error)) {
      throw new RequestInputError(EMAIL_OR_DOCUMENT_IN_USE);
    }
    throw error;
  }
}

/** Cadastro pelo site: titular da empresa, com o teste de 15 dias do módulo. O tipo nunca vem do pedido. */
export function registerCompany(db: TendersDb, input: CompanyOwnerInput, now: Date, lookupSource?: CompanyLookupSource): Promise<CreatedCompanyOwner> {
  return createCompanyOwner(db, { ...input, lookupSource, type: 'titular', moduleAccess: 'trial' }, now);
}

/** Cadastro pelo Google: titular sem senha, já ligado à conta Google, com o mesmo teste de 15 dias. */
export function registerCompanyWithGoogle(
  db: TendersDb, input: GoogleCompanyOwnerInput, now: Date, lookupSource?: CompanyLookupSource,
): Promise<CreatedCompanyOwner> {
  return createCompanyOwner(db, {
    email: input.google.email,
    password: null,
    googleId: input.google.googleId,
    company: input.company,
    ownerName: input.ownerName ?? input.google.name?.slice(0, 255) ?? undefined,
    lookupSource,
    type: 'titular',
    moduleAccess: 'trial',
  }, now);
}

/** Admin da plataforma (primeiro acesso, pelo terminal): a empresa dele entra com cortesia, sem prazo. */
export function createAdminAccount(db: TendersDb, input: CompanyOwnerInput, now: Date): Promise<CreatedCompanyOwner> {
  return createCompanyOwner(db, { ...input, type: 'admin', moduleAccess: 'courtesy' }, now);
}
