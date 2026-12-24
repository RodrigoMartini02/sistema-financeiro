import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { addCalendarDays, brasiliaDate, brasiliaDateTime } from '../collector/dates';
import type { CollectorLogger } from '../collector/logger';
import { COLLECTOR_LOCK_KEYS } from '../collector/repository';
import { users } from '../db/identity';
import { tenderEnabledAccounts, tenderNotificationPreferences, tenderNotifications, tenderUsersWithAccess } from '../db/schema';
import { notificationCategory, notificationTitle } from './notificationInbox';
import { startOfBrasiliaDay } from './noticeSearch';

type Channel = 'email' | 'digest';
const EMAIL_BATCH_LIMIT = 10;
const DIGEST_START = '08:00:00';
const DIGEST_LINK_LIMIT = 25;
const EMAILJS_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';

interface DeliveryMessage {
  email: string;
  name: string;
  subject: string;
  body: string;
}

function createSender(env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch) {
  const serviceId = env['EMAILJS_SERVICE_ID'];
  const templateId = env['TENDERS_NOTIFICATION_EMAIL_TEMPLATE_ID'];
  const userId = env['EMAILJS_USER_ID'];
  if (!serviceId || !templateId || !userId) return null;
  const origin = env['FRONTEND_URL'] ?? 'https://fin-gerence.com.br';
  return async ({ email, name, subject, body }: DeliveryMessage) => {
    const response = await fetcher(EMAILJS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        service_id: serviceId, template_id: templateId, user_id: userId,
        template_params: { to_email: email, to_name: name, assunto: subject, mensagem: body },
      }),
    });
    // 429 confirms rejection. Other failures may be ambiguous, so the claim is kept.
    if (response.status === 429) return false;
    if (!response.ok) throw new Error(`EmailJS HTTP ${response.status}`);
    return true;
  };
}

async function claimPending(db: TendersDb, channel: Channel, now: Date) {
  const notifications = tenderNotifications;
  const preference = tenderNotificationPreferences;
  const claimed = channel === 'email' ? notifications.emailSentAt : notifications.digestSentAt;
  const enabled = channel === 'email' ? preference.email : preference.digest;
  const startToday = startOfBrasiliaDay(brasiliaDate(now));
  const oldest = startOfBrasiliaDay(addCalendarDays(brasiliaDate(now), -1));
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${COLLECTOR_LOCK_KEYS.notificationDelivery})`);
    const eligible = and(eq(enabled, true), isNull(claimed),
      gte(notifications.createdAt, preference.updatedAt), gte(notifications.createdAt, oldest),
      channel === 'digest' ? lt(notifications.createdAt, startToday) : undefined,
      sql`licitacoes.fn_conta_com_acesso(${tenderEnabledAccounts})`);
    const pending = tx.select({
      id: notifications.id, accountId: notifications.accountId, userId: notifications.userId,
      title: notifications.title, link: notifications.link, email: users.email, name: users.name,
    }).from(notifications)
      .innerJoin(preference, and(eq(preference.accountId, notifications.accountId), eq(preference.userId, notifications.userId),
        eq(preference.category, notificationCategory)))
      .innerJoin(tenderUsersWithAccess, and(eq(tenderUsersWithAccess.accountId, notifications.accountId), eq(tenderUsersWithAccess.userId, notifications.userId)))
      .innerJoin(tenderEnabledAccounts, eq(tenderEnabledAccounts.accountId, notifications.accountId))
      .innerJoin(users, eq(users.id, notifications.userId));
    const recipients = channel === 'digest' ? await tx.selectDistinct({
      accountId: notifications.accountId, userId: notifications.userId,
    }).from(notifications)
      .innerJoin(preference, and(eq(preference.accountId, notifications.accountId), eq(preference.userId, notifications.userId),
        eq(preference.category, notificationCategory)))
      .innerJoin(tenderUsersWithAccess, and(eq(tenderUsersWithAccess.accountId, notifications.accountId), eq(tenderUsersWithAccess.userId, notifications.userId)))
      .innerJoin(tenderEnabledAccounts, eq(tenderEnabledAccounts.accountId, notifications.accountId))
      .where(eligible).orderBy(notifications.accountId, notifications.userId).limit(EMAIL_BATCH_LIMIT) : null;
    if (recipients?.length === 0) return [];
    const selection = recipients ? or(...recipients.map((recipient) => and(
      eq(notifications.accountId, recipient.accountId), eq(notifications.userId, recipient.userId),
    ))) : undefined;
    const read = pending.where(and(eligible, selection)).orderBy(asc(notifications.id));
    const rows = channel === 'email' ? await read.limit(EMAIL_BATCH_LIMIT) : await read;
    if (!rows.length) return rows;
    await tx.update(notifications).set(channel === 'email' ? { emailSentAt: now.toISOString() } : { digestSentAt: now.toISOString() })
      .where(and(isNull(claimed), inArray(notifications.id, rows.map(({ id }) => id))));
    return rows;
  });
}

export function startNotificationDelivery(db: TendersDb, env: NodeJS.ProcessEnv, logger: CollectorLogger) {
  const send = createSender(env);
  if (!send) return null;
  let base: URL;
  try {
    base = new URL('/licitacoes/app/', env['FRONTEND_URL'] || 'https://fin-gerence.com.br');
  } catch {
    logger.warn('O endereço do frontend é inválido para o envio de avisos de Licitações');
    return null;
  }
  let running: Promise<unknown> | undefined;

  async function deliver(channel: Channel, now: Date) {
    const rows = await claimPending(db, channel, now);
    const grouped = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = channel === 'email' ? String(row.id) : `${row.accountId}:${row.userId}`;
      const group = grouped.get(key) ?? [];
      group.push(row);
      grouped.set(key, group);
    }
    for (const group of grouped.values()) {
      const first = group[0]!;
      const lines = group.slice(0, DIGEST_LINK_LIMIT).map(({ title, link }) => {
        const target = new URL(base);
        if (/^\/(?!\/)[^\\\s]*$/.test(link)) {
          const [path, query] = link.split('?', 2);
          target.pathname += path!.slice(1);
          target.search = query ?? '';
        }
        return `${notificationTitle(title)}\n${target.href}`;
      });
      if (group.length > DIGEST_LINK_LIMIT) lines.push(`Mais notificações em ${base.href}`);
      try {
        const sent = await send!({
          email: first.email, name: first.name,
          subject: channel === 'email' ? `Fin-Gerence · ${notificationTitle(first.title)}` : 'Fin-Gerence · Resumo diário',
          body: lines.join('\n\n'),
        });
        if (!sent) {
          await db.update(tenderNotifications).set(channel === 'email' ? { emailSentAt: null } : { digestSentAt: null })
            .where(inArray(tenderNotifications.id, group.map(({ id }) => id)));
        }
      } catch (error) {
        logger.warn('Falha no envio de avisos de Licitações', { channel, notificationId: first.id, error });
      }
    }
  }

  const tick = () => {
    if (running) return;
    const now = new Date();
    running = (async () => {
      await deliver('email', now);
      if (brasiliaDateTime(now).slice(11) >= DIGEST_START) await deliver('digest', now);
    })().catch((error) => logger.warn('Falha ao consultar a fila de avisos de Licitações', { error }))
      .finally(() => { running = undefined; });
  };
  const interval = setInterval(tick, 60_000);
  interval.unref();
  tick();
  return async () => {
    clearInterval(interval);
    await running;
  };
}
