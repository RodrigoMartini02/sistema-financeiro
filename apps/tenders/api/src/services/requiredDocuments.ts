import { and, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import { brasiliaDate } from '../collector/dates';
import type { TendersDb } from '../collector/database';
import { users } from '../db/identity';
import { tenderDocuments, tenderPeople } from '../db/schema';
import {
  COMPANY_REQUIRED_DOCUMENT_TYPES, PERSONAL_DOCUMENT_TYPE, POWER_OF_ATTORNEY_TYPE, personRequiredDocumentTypes, type TenderRole,
} from '../domains';

// Documentos obrigatórios por usuário (task F, parte F2; plano .plans/documentos-F-cadastro-e-bloqueio.md).
// Calculados sobre o cofre, sem tabela própria:
// - empresa (responsabilidade do titular): Cartão CNPJ, Contrato social e pelo menos um Balanço, de
//   qualquer exercício. Alterações contratuais e atestados são opcionais;
// - cada ficha: Documento pessoal e, se for Representante sem ser sócio-administrador, a Procuração. A ficha com login
//   é responsabilidade do próprio usuário; a ficha sem login (sócios e outras pessoas), do titular;
// - quem entrou sem ficha (o titular que não é sócio, ou o dependente) precisa cadastrá-la, com o Documento pessoal.
// Cumprido = há documento vigente (não substituído) do tipo, da pessoa certa (ou da empresa), vencendo hoje ou depois
// (dia de Brasília) ou sem vencimento. Vencendo em até 5 dias ainda vale.

const REQUIRED_TYPES = [...COMPANY_REQUIRED_DOCUMENT_TYPES, PERSONAL_DOCUMENT_TYPE, POWER_OF_ATTORNEY_TYPE];

export type RequiredDocumentStatus = 'OK' | 'MISSING' | 'EXPIRED';

export interface RequiredDocument {
  type: string;
  /** null: documento da empresa, ou da ficha que ainda não existe (`needsPerson`). */
  personId: number | null;
  personName: string | null;
  status: RequiredDocumentStatus;
  /** O vencimento mais distante entre os vigentes do tipo; null quando não há nenhum ou quando algum não vence. */
  validUntil: string | null;
  /** Quem entrou ainda não tem ficha: cadastrá-la (com o Documento pessoal) cumpre o item. */
  needsPerson?: true;
}

export interface RequiredDocumentsView {
  items: RequiredDocument[];
  /** Itens que faltam ou venceram: com algum, o módulo fica bloqueado para este usuário. */
  pending: number;
}

export interface RequiredDocumentsActor {
  accountId: number;
  userId: number;
  role: TenderRole;
}

function digits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

export async function listRequiredDocuments(db: TendersDb, actor: RequiredDocumentsActor, now: Date): Promise<RequiredDocumentsView> {
  const today = brasiliaDate(now);
  const [people, latest] = await Promise.all([
    db.select({ id: tenderPeople.id, name: tenderPeople.name, cpf: tenderPeople.cpf, roles: tenderPeople.roles, userId: tenderPeople.userId })
      .from(tenderPeople)
      .where(eq(tenderPeople.accountId, actor.accountId))
      .orderBy(tenderPeople.name, tenderPeople.id),
    db.select({ type: tenderDocuments.type, personId: tenderDocuments.personId, validUntil: max(tenderDocuments.validUntil),
      neverExpires: sql<boolean>`bool_or(${tenderDocuments.validUntil} is null)` })
      .from(tenderDocuments)
      .where(and(eq(tenderDocuments.accountId, actor.accountId), isNull(tenderDocuments.supersededAt),
        inArray(tenderDocuments.type, REQUIRED_TYPES)))
      .groupBy(tenderDocuments.type, tenderDocuments.personId),
  ]);
  const newest = new Map(latest.map(({ type, personId, validUntil, neverExpires }) =>
    [`${type}:${personId ?? ''}`, neverExpires ? null : validUntil]));
  const item = (type: string, person?: { id: number; name: string }): RequiredDocument => {
    const validUntil = newest.get(`${type}:${person?.id ?? ''}`);
    return {
      type, personId: person?.id ?? null, personName: person?.name ?? null, validUntil: validUntil ?? null,
      status: validUntil === undefined ? 'MISSING' : validUntil === null || validUntil >= today ? 'OK' : 'EXPIRED',
    };
  };

  const titular = actor.role === 'TITULAR';
  const mine = people.filter(({ userId }) => userId === actor.userId);
  const responsible = titular ? [...mine, ...people.filter(({ userId }) => userId === null)] : mine;
  const items: RequiredDocument[] = titular ? COMPANY_REQUIRED_DOCUMENT_TYPES.map((type) => item(type)) : [];
  for (const person of responsible) {
    for (const type of personRequiredDocumentTypes(person.roles)) items.push(item(type, person));
  }
  if (mine.length === 0) {
    // Sem ficha ligada ao login. O titular sócio já tem a ficha (sem login) com o mesmo CPF: ela basta.
    let hasSheet = false;
    if (titular) {
      const [owner] = await db.select({ document: users.document }).from(users).where(eq(users.id, actor.userId)).limit(1);
      const cpf = digits(owner?.document);
      hasSheet = cpf.length === 11 && people.some((person) => person.userId === null && person.cpf === cpf);
    }
    if (!hasSheet) {
      items.push({ type: PERSONAL_DOCUMENT_TYPE, personId: null, personName: null, status: 'MISSING', validUntil: null, needsPerson: true });
    }
  }
  return { items, pending: items.filter(({ status }) => status !== 'OK').length };
}
