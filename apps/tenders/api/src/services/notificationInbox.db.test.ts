import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { RequestInputError } from '../utils/requestInput';
import type { TendersDb } from '../collector/database';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertTestNotice,
  withRollback,
} from '../collector/dbTestSupport';
import { tenderNotifications } from '../db/schema';
import type { TenderNotificationType } from '../domains';
import { addAccountMember, requesterOf, uniqueToken } from './apiTestSupport';
import {
  countUnreadNotifications,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreference,
} from './notificationInbox';

// Notificações (escopo, seção 8.3): cada pessoa só vê e marca as próprias, na conta.

async function notify(
  tx: TendersDb,
  owner: { accountId: number; userId: number },
  type: TenderNotificationType,
  options: { read?: boolean } = {},
): Promise<number> {
  const noticeId = await insertTestNotice(tx, { procurementObject: `Edital ${uniqueToken()}` });
  const [row] = await tx
    .insert(tenderNotifications)
    .values({
      ...owner,
      type,
      title: `Notificação ${type}`,
      link: `/editais/${noticeId}`,
      noticeId,
      reference: type === 'NOVO_EDITAL' ? null : uniqueToken(),
      readAt: options.read ? '2026-10-01T10:00:00' : null,
    })
    .returning({ id: tenderNotifications.id });
  return row?.id ?? 0;
}

describe('notificações da pessoa (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('lista, contagem e marcar: só as da própria pessoa, na conta', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'notif');
      const other = await createTestAccount(tx, 'notif-outra');
      const colleague = await addAccountMember(tx, account, 'notif-colega', { access: true });
      const me = requesterOf(account);
      const colleagueRequester = { accountId: account.accountId, userId: colleague };

      const newNotice = await notify(tx, me, 'NOVO_EDITAL');
      await notify(tx, me, 'PRAZO_1D');
      await notify(tx, me, 'EDITAL_ALTERADO', { read: true });
      const fromColleague = await notify(tx, colleagueRequester, 'NOVO_EDITAL');
      await notify(tx, requesterOf(other), 'NOVO_EDITAL');

      const all = await listNotifications(tx, me, 1, 20);
      assert.equal(all.total, 3);
      assert.ok(all.items.every((item) => item.link.startsWith('/editais/')));

      const paged = await listNotifications(tx, me, 2, 2);
      assert.equal(paged.items.length, 1);
      assert.equal(paged.totalPages, 2);

      assert.equal(await countUnreadNotifications(tx, me), 2);
      await markNotificationRead(tx, me, newNotice);
      await markNotificationRead(tx, me, newNotice);
      assert.equal(await countUnreadNotifications(tx, me), 1);

      await assert.rejects(
        markNotificationRead(tx, me, fromColleague),
        (error: unknown) => error instanceof RequestInputError && error.status === 404,
      );
      assert.equal(await markAllNotificationsRead(tx, me), 1);
      assert.equal(await countUnreadNotifications(tx, me), 0);
      assert.equal(await countUnreadNotifications(tx, colleagueRequester), 1, 'as da colega continuam não lidas');
    });
  });

  test('agrupa contratos no mesmo dia, prioriza prazos e aplica preferências por destinatário', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'inbox-grouped');
      const colleague = await addAccountMember(tx, account, 'inbox-grouped-colega', { access: true });
      const me = requesterOf(account);
      const other = { accountId: account.accountId, userId: colleague };
      const deadline = await notify(tx, me, 'PRAZO_1D');
      for (const requester of [me, other]) {
        await tx.insert(tenderNotifications).values([1, 2].map((sequence) => ({
          ...requester,
          type: 'CONTRATO_NOVO_CONCORRENTE' as const,
          title: 'Novo contrato de Alfa',
          link: '/contratos/novo',
          contractKey: `12345678000188-2-${sequence}/2026`,
          reference: '2026-12-06',
          context: { supplierCnpj: '11222333000181', supplierName: 'Alfa', agencyName: 'Órgão Alfa', state: 'SP', value: 100 },
          createdAt: '2026-12-06T15:00:00-03:00',
        })));
      }
      const inbox = await listNotifications(tx, me, 1, 10, { grouped: true, unread: true });
      assert.equal(inbox.items[0]?.id, deadline);
      assert.equal(inbox.items[1]?.groupCount, 2);
      await markNotificationRead(tx, me, inbox.items[1]!.id, true);
      assert.equal(await countUnreadNotifications(tx, me), 1);
      assert.equal(await countUnreadNotifications(tx, other), 2);
      await saveNotificationPreference(tx, other, { category: 'competitors', bell: false, digest: true, email: false });
      assert.equal(await countUnreadNotifications(tx, other), 0);
      assert.equal((await listNotifications(tx, other, 1, 10, { grouped: true, category: 'competitors' })).total, 0);
    });
  });
});
