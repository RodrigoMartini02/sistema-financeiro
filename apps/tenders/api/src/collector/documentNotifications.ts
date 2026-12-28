import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { tenderDocuments, tenderDocumentTypes, tenderEnabledAccounts, tenderNotifications, tenderPeople, tenderUsersWithAccess } from '../db/schema';
import { documentGroup, type DocumentPage, type DocumentTypeGroup, type TenderNotificationType, type TenderRole } from '../domains';
import { DOCUMENT_WARNING_DAYS, calendarDaysBetween, expiryNoticeType } from '../services/documentStatus';
import type { TendersDb } from './database';
import { addCalendarDays } from './dates';

// Um único aviso por documento, 5 dias antes do vencimento (task B), com uma chave única por conta, pessoa, documento e
// vencimento: um novo vencimento avisa de novo. Vias antigas (substituídas) e documentos vencidos ficam de fora.
//
// Os destinatários saem da view licitacoes.usuario_com_acesso (o coletor roda com um usuário restrito, que não lê a identidade
// em `public`): o titular e os dependentes ativos com acesso, para documento da empresa; só o titular, para documento de
// pessoa (dado pessoal de terceiros). Só contas com acesso valendo recebem (licitacoes.fn_conta_com_acesso).

const INSERT_BATCH_SIZE = 500;

/** Contas com o módulo valendo: a mesma regra da trava de acesso. */
const accessibleAccount = alias(tenderEnabledAccounts, 'h');
const hasAccess = sql`licitacoes.fn_conta_com_acesso(${sql.identifier('h')})`;

/** O que a etapa fez, para `details.documents` da execução. */
export interface DocumentNoticeSummary {
  /** Documentos vigentes de contas com acesso que vencem nos próximos 5 dias. */
  expiring: number;
  /** Avisos criados (os repetidos não contam). */
  created: number;
}

interface ExpiringDocument {
  id: number;
  accountId: number;
  type: string;
  /** Nome, página e grupo do tipo da conta (`tipo_documento`). */
  typeName: string | null;
  page: DocumentPage | null;
  group: DocumentTypeGroup | null;
  personId: number | null;
  fileName: string;
  /** AAAA-MM-DD. */
  validUntil: string;
  personName: string | null;
}

/** AAAA-MM-DD → DD/MM/AAAA. */
function formatDay(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

/** O texto e o destino do aviso de um documento (puro, para ter teste). */
export function documentNoticeContent(
  document: Pick<ExpiringDocument, 'typeName' | 'page' | 'personId' | 'fileName' | 'validUntil' | 'personName'>,
): { title: string; message: string | null; link: string } {
  const name = document.typeName ?? 'Documento';
  const owner = document.personName === null ? '' : ` de ${document.personName}`;
  return {
    title: `${name}${owner} vence em ${formatDay(document.validUntil)}`,
    // Documentos do mesmo tipo convivem: o nome do arquivo diz qual deles vence.
    message: document.fileName,
    link: '/documentos?aba=' + (documentGroup(document.page ? { page: document.page } : undefined) ?? 'habilitacao'),
  };
}

/** Os documentos vigentes (sem via nova) que vencem de hoje (`today`, AAAA-MM-DD) até 5 dias adiante, de contas com acesso. */
async function readExpiringDocuments(db: TendersDb, today: string): Promise<ExpiringDocument[]> {
  return db
    .select({
      id: tenderDocuments.id,
      accountId: tenderDocuments.accountId,
      type: tenderDocuments.type,
      typeName: tenderDocumentTypes.name,
      page: tenderDocumentTypes.page,
      group: tenderDocumentTypes.group,
      personId: tenderDocuments.personId,
      fileName: tenderDocuments.fileName,
      // O filtro abaixo só traz documentos com vencimento.
      validUntil: sql<string>`${tenderDocuments.validUntil}::text`,
      personName: tenderPeople.name,
    })
    .from(tenderDocuments)
    .innerJoin(accessibleAccount, eq(accessibleAccount.accountId, tenderDocuments.accountId))
    .leftJoin(tenderDocumentTypes, and(eq(tenderDocumentTypes.accountId, tenderDocuments.accountId),
      eq(tenderDocumentTypes.id, tenderDocuments.type)))
    .leftJoin(tenderPeople, and(eq(tenderPeople.id, tenderDocuments.personId), eq(tenderPeople.accountId, tenderDocuments.accountId)))
    .where(and(
      hasAccess,
      isNull(tenderDocuments.supersededAt),
      gte(tenderDocuments.validUntil, today),
      lte(tenderDocuments.validUntil, addCalendarDays(today, DOCUMENT_WARNING_DAYS)),
    ));
}

/** Quem pode usar o módulo em cada uma das contas (o titular e os dependentes com acesso). */
async function readAccountUsers(db: TendersDb, accountIds: number[]): Promise<Map<number, Array<{ userId: number; role: TenderRole }>>> {
  const rows = await db
    .select({ accountId: tenderUsersWithAccess.accountId, userId: tenderUsersWithAccess.userId, role: tenderUsersWithAccess.role })
    .from(tenderUsersWithAccess)
    .where(inArray(tenderUsersWithAccess.accountId, accountIds));
  const usersByAccount = new Map<number, Array<{ userId: number; role: TenderRole }>>();
  for (const row of rows) {
    usersByAccount.set(row.accountId, [...(usersByAccount.get(row.accountId) ?? []), { userId: row.userId, role: row.role }]);
  }
  return usersByAccount;
}

/**
 * DOCUMENTO_VENCE_5D do dia `today` (AAAA-MM-DD, Brasília): para cada documento vigente que vence nos próximos 5 dias, um
 * aviso por pessoa que pode vê-lo. Roda na etapa de lembretes de prazo da rotina diária.
 */
export async function notifyExpiringDocuments(db: TendersDb, today: string): Promise<DocumentNoticeSummary> {
  const documents = await readExpiringDocuments(db, today);
  const summary: DocumentNoticeSummary = { expiring: documents.length, created: 0 };
  if (documents.length === 0) {
    return summary;
  }
  const usersByAccount = await readAccountUsers(db, [...new Set(documents.map((document) => document.accountId))]);

  const notifications: Array<typeof tenderNotifications.$inferInsert> = documents.flatMap((document) => {
    const remaining = calendarDaysBetween(today, document.validUntil);
    const type: TenderNotificationType | null = expiryNoticeType(remaining);
    if (type === null) {
      return [];
    }
    const content = documentNoticeContent(document);
    // Documento de pessoa: só o titular. Documento da empresa: o titular e os dependentes com acesso.
    const recipients = (usersByAccount.get(document.accountId) ?? [])
      .filter((user) => user.role === 'TITULAR' || (document.personId === null && document.group !== 'PESSOAIS'));
    return recipients.map((user) => ({
      accountId: document.accountId,
      userId: user.userId,
      type,
      title: content.title,
      message: content.message,
      link: content.link,
      documentId: document.id,
      reference: document.validUntil,
    }));
  });

  for (let start = 0; start < notifications.length; start += INSERT_BATCH_SIZE) {
    const batch = notifications.slice(start, start + INSERT_BATCH_SIZE);
    const inserted = await db.insert(tenderNotifications).values(batch).onConflictDoNothing().returning({ id: tenderNotifications.id });
    summary.created += inserted.length;
  }
  return summary;
}
