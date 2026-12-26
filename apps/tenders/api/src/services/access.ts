import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { accountMembers, accounts } from '../db/identity';
import type { TendersDb } from '../collector/database';
import { tenderEnabledAccounts, tenderMemberAccess } from '../db/schema';
import type { TenderRole } from '../domains';

// Conta da requisição e as travas do módulo (escopo, seção 11; plano
// .plans/licitacoes-produto.md):
// 1. a conta precisa ter o módulo com acesso válido: cortesia, teste, período
//    pago ou recorrente (licitacoes.fn_conta_com_acesso, migration 0080);
// 2. o titular sempre entra; o dependente precisa de linha em acesso_membro.
// A conta nunca vem do app: é sempre a da pessoa (cada login tem uma empresa;
// o dependente, a do vínculo). Não há troca de conta (plano entrada-em-licitacoes, B).

export function canManageCompany(role: TenderRole) {
  return role === 'TITULAR' || role === 'DEPENDENTE';
}

export interface TenderAccount {
  id: number;
  name: string;
  legalName?: string;
  type: 'empresa';
}

export interface TenderAccess {
  account: TenderAccount;
  userId: number;
  role: TenderRole;
  isPlatformAdmin: boolean;
}

export interface TenderRequester {
  id: number;
  type: 'membro' | 'titular' | 'admin';
}

export type TenderAccessResult =
  | { allowed: true; access: TenderAccess }
  | { allowed: false; reason: 'notFound' | 'memberWithoutAccess' }
  /** Conta com o módulo, mas sem teste, período pago nem recorrente valendo. */
  | { allowed: false; reason: 'subscriptionExpired'; role: TenderRole; account: TenderAccount };

const NOT_FOUND: TenderAccessResult = { allowed: false, reason: 'notFound' };

/** Dependente ativo de alguma conta: não cuida da assinatura (o plano é do titular). */
export async function isAccountMember(db: TendersDb, userId: number): Promise<boolean> {
  const [membership] = await db
    .select({ accountId: accountMembers.accountId })
    .from(accountMembers)
    .where(and(eq(accountMembers.userId, userId), eq(accountMembers.status, 'ativo')))
    .limit(1);
  return membership !== undefined;
}

// A função recebe a linha inteira da conta_habilitada, pelo nome da tabela no FROM.
const hasModuleAccess = sql<boolean>`licitacoes.fn_conta_com_acesso(${sql.raw('conta_habilitada')})`;

interface ModuleAccount extends Omit<TenderAccount, 'legalName'> {
  legalName: string | null;
  hasAccess: boolean;
}

function toAccount({ id, name, legalName, type }: ModuleAccount): TenderAccount {
  return { id, name, type, ...(legalName ? { legalName } : {}) };
}

/**
 * Contas ativas com o módulo ligado (com ou sem acesso valendo agora): a
 * marcada como padrão primeiro, depois a mais antiga.
 */
async function findModuleAccounts(db: TendersDb, condition: SQL | undefined): Promise<ModuleAccount[]> {
  return db
    .select({ id: accounts.id, name: accounts.name, legalName: accounts.legalName, type: accounts.type, hasAccess: hasModuleAccess })
    .from(accounts)
    .innerJoin(
      tenderEnabledAccounts,
      and(eq(tenderEnabledAccounts.accountId, accounts.id), eq(tenderEnabledAccounts.active, true)),
    )
    .where(and(condition, sql`coalesce(${accounts.active}, true)`))
    .orderBy(desc(accounts.isDefault), asc(accounts.id));
}

/**
 * Resolve a conta da pessoa e confere as travas.
 * - Membro ativo de uma conta: a conta do vínculo.
 * - Titular: a conta dele com o módulo; se houver mais de uma (dado antigo), a
 *   primeira com acesso valendo (a padrão, depois a mais antiga).
 * - Conta com o módulo, mas vencida: `subscriptionExpired` (o app mostra a
 *   assinatura ao titular e pede ao dependente que fale com ele).
 */
export async function resolveTenderAccess(db: TendersDb, requester: TenderRequester): Promise<TenderAccessResult> {
  const isPlatformAdmin = requester.type === 'admin';
  const [membership] = await db
    .select({ accountId: accountMembers.accountId })
    .from(accountMembers)
    .where(and(eq(accountMembers.userId, requester.id), eq(accountMembers.status, 'ativo')))
    .limit(1);

  if (membership) {
    const [account] = await findModuleAccounts(db, eq(accounts.id, membership.accountId));
    if (!account) {
      return NOT_FOUND;
    }
    const [grant] = await db
      .select({ userId: tenderMemberAccess.userId })
      .from(tenderMemberAccess)
      .where(and(eq(tenderMemberAccess.accountId, account.id), eq(tenderMemberAccess.userId, requester.id)))
      .limit(1);
    if (!grant) {
      return { allowed: false, reason: 'memberWithoutAccess' };
    }
    if (!account.hasAccess) {
      return { allowed: false, reason: 'subscriptionExpired', role: 'DEPENDENTE', account: toAccount(account) };
    }
    return {
      allowed: true,
      access: { account: toAccount(account), userId: requester.id, role: 'DEPENDENTE', isPlatformAdmin },
    };
  }

  const ownedAccounts = await findModuleAccounts(db, eq(accounts.userId, requester.id));
  const account = ownedAccounts.find((owned) => owned.hasAccess) ?? ownedAccounts[0];
  if (!account) {
    return NOT_FOUND;
  }
  if (!account.hasAccess) {
    return { allowed: false, reason: 'subscriptionExpired', role: 'TITULAR', account: toAccount(account) };
  }
  return {
    allowed: true,
    access: { account: toAccount(account), userId: requester.id, role: 'TITULAR', isPlatformAdmin },
  };
}
