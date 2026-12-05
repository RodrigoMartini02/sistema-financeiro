import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { inArray } from 'drizzle-orm';
import { withTempDirectory } from '../contractStore/storeTestSupport';
import { tenderCollectionRuns } from '../db/schema';
import { TENDER_MODALITY_IDS } from '../domains';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { readContractQueryWindows } from './contractProgress';
import { closeLocalTestDatabase, createTestCollectorContext, databaseTestsSkipReason, withRollback } from './dbTestSupport';
import { recoveryWindows, runLocalRecovery } from './localRecovery';
import { PNCP_CONTRACT_ENDPOINTS } from './pncpClient';
import { COLLECTOR_LOCK_KEYS, tryAcquireCollectorLock } from './repository';
import { noticeDailyWindowCompleted, runIncremental } from './runs';

test('reparo local divide a faixa em blocos contíguos, inclusive na virada do ano', () => {
  assert.deepEqual(recoveryWindows({ from: '2026-12-28', to: '2027-01-06' }), [
    { from: '2026-12-28', to: '2027-01-04' },
    { from: '2027-01-05', to: '2027-01-06' },
  ]);
});

describe('recuperação local e marcos por esfera', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('repara apenas a pendência e a execução seguinte reaproveita os marcos', async () => {
    await withTempDirectory(async (directory) => withRollback(async (tx) => {
      const window = { from: '2026-12-04', to: '2026-12-04' };
      const keys = ['publicacao', 'atualizacao'].flatMap((endpoint) => TENDER_MODALITY_IDS.map((modality) => `pncp/${endpoint}/${modality}/*`));
      await tx.delete(tenderCollectionRuns).where(inArray(tenderCollectionRuns.type, ['INCREMENTAL', 'CONTRATOS_DIARIA']));
      await tx.insert(tenderCollectionRuns).values([
        { type: 'INCREMENTAL', status: 'PARCIAL', details: { source: 'pncp', coverage: 'municipal', operation: 'daily',
          queries: keys.slice(0, -1).map((key) => ({ key, ...window, completed: true })) } },
        { type: 'CONTRATOS_DIARIA', status: 'SUCESSO', details: { coverage: 'municipal',
          queries: PNCP_CONTRACT_ENDPOINTS.map((endpoint) => ({ endpoint, ...window, completed: true })) } },
      ]);
      const { storage } = createMemoryStorage();
      const requestedDays: Array<string | null> = [];
      let now = new Date('2026-12-05T12:00:00Z');
      const context = createTestCollectorContext(tx, {
        noticesFetch: (url) => { requestedDays.push(url.searchParams.get('dataInicial')); return new Response(null, { status: 204 }); },
        contractsFetch: () => { throw new Error('consulta de contratos já confirmada'); },
        now: () => now, storage, contractWorkDirectory: directory,
      });
      const options = { window, apply: true, maxMinutes: 75, historyWindows: [] };
      assert.equal(await runLocalRecovery(context, { ...options, apply: false }), true);
      assert.deepEqual(requestedDays, []);
      const lock = await tryAcquireCollectorLock(context.pool, COLLECTOR_LOCK_KEYS.orchestration);
      assert.ok(lock);
      try {
        await assert.rejects(runLocalRecovery(context, options), /outra rotina de coleta/);
      } finally {
        await lock.release();
      }
      assert.equal(await runLocalRecovery(context, options), true);
      assert.equal(await runLocalRecovery(context, options), true);
      assert.deepEqual(requestedDays, ['20261204']);

      now = new Date('2026-12-06T12:00:00Z');
      context.config.coverage = 'municipal';
      assert.equal(noticeDailyWindowCompleted(await runIncremental(context)), true);
      assert.equal(requestedDays.length, keys.length + 1);
      assert.ok(requestedDays.slice(1).every((day) => day === '20261205'));
    }));
  });

  test('marcos dos pilotos estadual e federal ficam fora da retomada municipal e nacional', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(inArray(tenderCollectionRuns.type, ['CONTRATOS_DIARIA']));
      await tx.insert(tenderCollectionRuns).values(['municipal', 'national', 'E', 'F'].map((coverage, index) => ({
        type: 'CONTRATOS_DIARIA' as const, status: 'SUCESSO' as const,
        details: { coverage, queries: [{ endpoint: 'contratos', from: `2026-12-0${index + 1}`, to: `2026-12-0${index + 1}`, completed: true }] },
      })));
      const days = async (scope: Parameters<typeof readContractQueryWindows>[1]) =>
        (await readContractQueryWindows(tx, scope)).map(({ to }) => to).sort();
      assert.deepEqual(await days('municipal'), ['2026-12-01', '2026-12-02']);
      assert.deepEqual(await days('national'), ['2026-12-02']);
      assert.deepEqual(await days('E'), ['2026-12-03']);
      assert.deepEqual(await days('F'), ['2026-12-04']);
    });
  });
});
