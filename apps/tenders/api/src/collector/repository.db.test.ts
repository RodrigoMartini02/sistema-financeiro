import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { tenderNotices } from '../db/schema';
import {
  buildNoticeRow,
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertTestNotice,
  localTestPool,
  trackNotice,
  withRollback,
} from './dbTestSupport';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock, upsertNoticePage } from './repository';

describe('repositório do coletor (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('upsert: novo, inalterado e atualizado', async () => {
    await withRollback(async (tx) => {
      const first = buildNoticeRow({ procurementObject: 'Sistema de gestão tributária' });
      const second = buildNoticeRow({ procurementObject: 'Digitalização de documentos' });

      const inserted = await upsertNoticePage(tx, [first, second]);
      assert.equal(inserted.insertedIds.length, 2);
      assert.equal(inserted.updatedIds.length, 0);
      assert.deepEqual(inserted.changedControlNumbers.sort(), [first.pncpControlNumber, second.pncpControlNumber].sort());

      const unchanged = await upsertNoticePage(tx, [first, second]);
      assert.deepEqual(unchanged, { insertedIds: [], updatedIds: [], changedControlNumbers: [], unchangedCount: 2 });

      // Objeto novo: o hash recalculado muda.
      const changedFirst = buildNoticeRow({ ...first, procurementObject: 'Sistema de gestão tributária e ISS', payloadHash: undefined });
      const updated = await upsertNoticePage(tx, [changedFirst, second]);
      assert.equal(updated.insertedIds.length, 0);
      assert.equal(updated.updatedIds.length, 1);
      assert.deepEqual(updated.changedControlNumbers, [first.pncpControlNumber], 'só o alterado vai para o arquivo bruto');
      assert.equal(updated.unchangedCount, 1);

      const [stored] = await tx
        .select({ procurementObject: tenderNotices.procurementObject })
        .from(tenderNotices)
        .where(eq(tenderNotices.pncpControlNumber, first.pncpControlNumber));
      assert.equal(stored?.procurementObject, 'Sistema de gestão tributária e ISS');
    });
  });

  test('upsert: só a data de atualização mudou também regrava', async () => {
    await withRollback(async (tx) => {
      const row = buildNoticeRow({ pncpUpdatedAt: '2026-10-01T10:00:00' });
      await upsertNoticePage(tx, [row]);
      const result = await upsertNoticePage(tx, [{ ...row, pncpUpdatedAt: '2026-10-02T10:00:00' }]);
      assert.equal(result.updatedIds.length, 1);
    });
  });

  test('upsert: o mesmo edital duas vezes na página não quebra', async () => {
    await withRollback(async (tx) => {
      const row = buildNoticeRow();
      const result = await upsertNoticePage(tx, [row, { ...row, procurementObject: 'Versão mais nova' }]);
      assert.equal(result.insertedIds.length, 1);
      const [stored] = await tx
        .select({ procurementObject: tenderNotices.procurementObject })
        .from(tenderNotices)
        .where(eq(tenderNotices.pncpControlNumber, row.pncpControlNumber));
      assert.equal(stored?.procurementObject, 'Versão mais nova');
    });
  });

  test('reprocessamento hist?rico mant?m a vers?o mais recente e o id do edital', async () => {
    await withRollback(async (tx) => {
      const row = buildNoticeRow({ proposalClosesAt: null, pncpUpdatedAt: '2026-10-02T10:00:00' });
      const [id] = (await upsertNoticePage(tx, [row])).insertedIds;
      const stale = buildNoticeRow({ ...row, pncpUpdatedAt: '2022-10-01T10:00:00', procurementObject: 'Publica??o antiga' });
      assert.equal((await upsertNoticePage(tx, [stale])).updatedIds.length, 0);
      const [stored] = await tx.select().from(tenderNotices).where(eq(tenderNotices.pncpControlNumber, row.pncpControlNumber));
      assert.equal(stored?.id, id);
      assert.equal(stored?.procurementObject, row.procurementObject);
      assert.equal(stored?.proposalClosesAt, null);
    });
  });

  test('lock: com uma coleta em andamento, a segunda não consegue o lock', async () => {
    const pool = localTestPool();
    const firstLock = await tryAcquireCollectorLock(pool, COLLECTOR_LOCK_KEYS.collection);
    assert.ok(firstLock, 'a primeira coleta deveria obter o lock');
    try {
      const secondLock = await tryAcquireCollectorLock(pool, COLLECTOR_LOCK_KEYS.collection);
      assert.equal(secondLock, null);
      const maintenanceLock = await tryAcquireCollectorLock(pool, COLLECTOR_LOCK_KEYS.maintenance);
      assert.ok(maintenanceLock, 'lembretes e limpeza usam outro lock');
      await maintenanceLock.release();
    } finally {
      await firstLock.release();
    }
    const afterRelease = await tryAcquireCollectorLock(pool, COLLECTOR_LOCK_KEYS.collection);
    assert.ok(afterRelease, 'liberado o lock, a próxima coleta consegue');
    await afterRelease.release();
  });
});
