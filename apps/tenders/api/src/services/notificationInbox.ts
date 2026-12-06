import { and, count, desc, eq, isNull, notExists, sql } from 'drizzle-orm';
import { RequestInputError } from '../utils/requestInput';
import type { TendersDb } from '../collector/database';
import { tenderNotificationPreferences, tenderNotifications } from '../db/schema';
import { NOTIFICATION_CATEGORIES, type NotificationCategory, type TenderNotificationType } from '../domains';
import { toBrasiliaIso } from './dates';
import type { Paginated } from './noticeSearch';

// Notificações do módulo (escopo, seção 8.3): o coletor grava, a API lê. Cada
// pessoa só vê e marca as próprias, na conta da requisição.

interface Requester {
  accountId: number;
  userId: number;
}

export interface NotificationView {
  id: number;
  type: TenderNotificationType;
  title: string;
  message: string | null;
  /** Caminho a partir do início do app do módulo (ex.: /editais/123 ou /contratos/<chave codificada>). */
  link: string;
  noticeId: number | null;
  /** Aviso de contrato (vencimento ou vencimento alterado): o número de controle do contrato. */
  contractKey: string | null;
  savedSearchId: number | null;
  readAt: string | null;
  createdAt: string | null;
  context?: typeof tenderNotifications.$inferSelect['context'];
  groupCount?: number;
}

function ownNotifications(requester: Requester) {
  return and(eq(tenderNotifications.accountId, requester.accountId), eq(tenderNotifications.userId, requester.userId));
}

export const notificationCategory = sql<NotificationCategory>`case
  when ${tenderNotifications.type} = 'CONTRATO_NOVO_CONCORRENTE' then 'competitors'
  when ${tenderNotifications.type} in ('DOCUMENTO_VENCE_30D', 'DOCUMENTO_VENCE_7D') then 'documents'
  when ${tenderNotifications.type} in ('PRAZO_3D', 'PRAZO_1D', 'CONTRATO_VENCE_30D', 'CONTRATO_VENCE_90D', 'CONTRATO_ALTERADO') then 'deadlines'
  else 'notices' end`;
const priority = sql`case when ${tenderNotifications.type} in ('PRAZO_1D', 'DOCUMENTO_VENCE_7D', 'CONTRATO_VENCE_30D')
  then 0 when ${notificationCategory} in ('deadlines', 'documents') then 1 else 2 end`;
const groupKey = sql<string>`case when ${tenderNotifications.type} = 'CONTRATO_NOVO_CONCORRENTE'
  then concat('competitor:', coalesce(${tenderNotifications.context}->>'supplierCnpj', ${tenderNotifications.title}),
    ':', to_char(${tenderNotifications.createdAt} AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD'))
  else 'notification:' || ${tenderNotifications.id}::text end`;

function bellEnabled(db: TendersDb) {
  return notExists(db.select({ enabled: tenderNotificationPreferences.bell }).from(tenderNotificationPreferences).where(and(
    eq(tenderNotificationPreferences.accountId, tenderNotifications.accountId),
    eq(tenderNotificationPreferences.userId, tenderNotifications.userId),
    eq(tenderNotificationPreferences.category, notificationCategory),
    eq(tenderNotificationPreferences.bell, false),
  )));
}

function ownedGroup(db: TendersDb, requester: Requester, notificationId: number) {
  const key = db.select({ key: groupKey }).from(tenderNotifications)
    .where(and(ownNotifications(requester), eq(tenderNotifications.id, notificationId)));
  return and(ownNotifications(requester), eq(groupKey, sql`(${key})`));
}

export async function listNotificationGroup(db: TendersDb, requester: Requester, notificationId: number): Promise<NotificationView[]> {
  const rows = await db.select().from(tenderNotifications)
    .where(and(ownedGroup(db, requester, notificationId), bellEnabled(db)))
    .orderBy(desc(tenderNotifications.createdAt), desc(tenderNotifications.id));
  if (!rows.length) throw new RequestInputError('Notificação não encontrada', 404);
  return rows.map((row) => ({ ...notificationView(row), context: row.context }));
}

export interface NotificationPreference {
  category: NotificationCategory;
  bell: boolean;
  email: boolean;
  digest: boolean;
}

export async function readNotificationPreferences(db: TendersDb, requester: Requester): Promise<NotificationPreference[]> {
  const rows = await db.select().from(tenderNotificationPreferences).where(and(
    eq(tenderNotificationPreferences.accountId, requester.accountId),
    eq(tenderNotificationPreferences.userId, requester.userId),
  ));
  return NOTIFICATION_CATEGORIES.map((category) => {
    const row = rows.find((item) => item.category === category);
    return { category, bell: row?.bell ?? true, email: row?.email ?? false, digest: row?.digest ?? false };
  });
}

export async function saveNotificationPreference(db: TendersDb, requester: Requester, value: NotificationPreference): Promise<NotificationPreference> {
  await db.insert(tenderNotificationPreferences).values({ ...requester, ...value }).onConflictDoUpdate({
    target: [tenderNotificationPreferences.accountId, tenderNotificationPreferences.userId, tenderNotificationPreferences.category],
    set: { bell: value.bell, email: value.email, digest: value.digest, updatedAt: sql`now()` },
  });
  return value;
}

// Título antigo do EDITAL_ALTERADO, gravado antes da parte 7 do plano
// .plans/licitacoes-base-nacional.md: a tela mostra o título atual, sem citar a fonte.
const LEGACY_CHANGED_NOTICE_TITLE = 'Edital acompanhado foi alterado no PNCP';
const CHANGED_NOTICE_TITLE = 'Edital acompanhado foi alterado';

export function notificationTitle(storedTitle: string): string {
  return storedTitle === LEGACY_CHANGED_NOTICE_TITLE ? CHANGED_NOTICE_TITLE : storedTitle;
}

export async function listNotifications(
  db: TendersDb,
  requester: Requester,
  page: number,
  perPage: number,
  options: { grouped?: boolean; unread?: boolean; category?: NotificationCategory } = {},
): Promise<Paginated<NotificationView>> {
  const where = and(ownNotifications(requester), bellEnabled(db),
    options.unread ? isNull(tenderNotifications.readAt) : undefined,
    options.category ? eq(notificationCategory, options.category) : undefined);
  if (options.grouped) {
    const groups = db.select({
      latestId: sql<number>`max(${tenderNotifications.id})`.mapWith(Number).as('representative_id'),
      groupCount: count().as('group_count'),
      anyUnread: sql<boolean>`bool_or(${tenderNotifications.readAt} IS NULL)`.as('any_unread'),
    }).from(tenderNotifications).where(where).groupBy(groupKey).as('grouped_notifications');
    const [rows, totals] = await Promise.all([
      db.select({ notification: tenderNotifications, groupCount: groups.groupCount, anyUnread: groups.anyUnread })
        .from(groups).innerJoin(tenderNotifications, eq(tenderNotifications.id, groups.latestId))
        .orderBy(priority, desc(tenderNotifications.createdAt), desc(tenderNotifications.id)).limit(perPage).offset((page - 1) * perPage),
      db.select({ total: count() }).from(groups),
    ]);
    const total = totals[0]?.total ?? 0;
    return {
      items: rows.map(({ notification, groupCount, anyUnread }) => ({
        ...notificationView(notification),
        groupCount,
        context: notification.context,
        readAt: anyUnread ? null : toBrasiliaIso(notification.readAt),
      })), page, perPage, total, totalPages: Math.ceil(total / perPage),
    };
  }
  const [rows, totals] = await Promise.all([
    db
      .select()
      .from(tenderNotifications)
      .where(where)
      .orderBy(desc(tenderNotifications.createdAt), desc(tenderNotifications.id))
      .limit(perPage)
      .offset((page - 1) * perPage),
    db.select({ total: count() }).from(tenderNotifications).where(where),
  ]);
  const total = totals[0]?.total ?? 0;
  return {
    items: rows.map(notificationView),
    page,
    perPage,
    total,
    totalPages: Math.ceil(total / perPage),
  };
}

function notificationView(row: typeof tenderNotifications.$inferSelect): NotificationView {
  return {
    id: row.id, type: row.type, title: notificationTitle(row.title), message: row.message, link: row.link,
    noticeId: row.noticeId, contractKey: row.contractKey, savedSearchId: row.savedSearchId,
    readAt: toBrasiliaIso(row.readAt), createdAt: toBrasiliaIso(row.createdAt),
  };
}

export async function countUnreadNotifications(db: TendersDb, requester: Requester): Promise<number> {
  const [row] = await db
    .select({ unread: count() })
    .from(tenderNotifications)
    .where(and(ownNotifications(requester), isNull(tenderNotifications.readAt), bellEnabled(db)));
  return row?.unread ?? 0;
}

/** Marca como lida; já lida continua com a data da primeira leitura. */
export async function markNotificationRead(db: TendersDb, requester: Requester, notificationId: number, grouped = false): Promise<void> {
  const match = grouped ? ownedGroup(db, requester, notificationId) : and(eq(tenderNotifications.id, notificationId), ownNotifications(requester));
  const updated = await db
    .update(tenderNotifications)
    .set({ readAt: sql`coalesce(${tenderNotifications.readAt}, now())` })
    .where(match)
    .returning({ id: tenderNotifications.id });
  if (updated.length === 0) {
    throw new RequestInputError('Notificação não encontrada', 404);
  }
}

export async function markAllNotificationsRead(db: TendersDb, requester: Requester): Promise<number> {
  const updated = await db
    .update(tenderNotifications)
    .set({ readAt: sql`now()` })
    .where(and(ownNotifications(requester), isNull(tenderNotifications.readAt), bellEnabled(db)))
    .returning({ id: tenderNotifications.id });
  return updated.length;
}
