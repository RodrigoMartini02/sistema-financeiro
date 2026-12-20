import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import { closeLocalTestDatabase, databaseTestsSkipReason, insertTestNotice, withRollback } from './dbTestSupport';
import { findImplausibleSourceDates, repairImplausibleSourceDates } from './sourceDateRepair';

describe('reparo das datas impossíveis das fontes municipais', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('lista e deixa vazias só as datas fora do intervalo', async () => {
    await withRollback(async (tx) => {
      const bad = await insertTestNotice(tx, { publishedAt: '3023-02-06T00:00:00-03:00' });
      const good = await insertTestNotice(tx, { publishedAt: '2025-03-14T00:00:00-03:00' });
      await tx.insert(tenderNoticeSourceRefs).values([
        { source: 'tce-teste', nativeId: 'ruim', noticeId: bad, sourceDate: '3023-02-06' },
        { source: 'tce-teste', nativeId: 'boa', noticeId: good, sourceDate: '2025-03-14' },
      ]);
      const found = (await findImplausibleSourceDates(tx)).find((row) => row.source === 'tce-teste');
      assert.deepEqual(found, { source: 'tce-teste', sourceDates: 1, publishedDates: 1 });

      const repaired = await repairImplausibleSourceDates(tx);
      assert.ok(repaired.sourceDates >= 1 && repaired.publishedDates >= 1);
      const notices = await tx.select({ id: tenderNotices.id, publishedAt: tenderNotices.publishedAt }).from(tenderNotices)
        .where(eq(tenderNotices.id, bad));
      assert.equal(notices[0]?.publishedAt, null);
      const refs = await tx.select({ nativeId: tenderNoticeSourceRefs.nativeId, sourceDate: tenderNoticeSourceRefs.sourceDate })
        .from(tenderNoticeSourceRefs).where(eq(tenderNoticeSourceRefs.source, 'tce-teste'));
      assert.deepEqual(Object.fromEntries(refs.map((row) => [row.nativeId, row.sourceDate])), { ruim: null, boa: '2025-03-14' });
      assert.equal((await findImplausibleSourceDates(tx)).some((row) => row.source === 'tce-teste'), false);
    });
  });
});
