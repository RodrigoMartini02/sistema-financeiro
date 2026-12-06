import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { tenderCollectionRuns } from '../db/schema';
import { TENDER_MODALITY_IDS } from '../domains';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { closeLocalTestDatabase, createTestCollectorContext, databaseTestsSkipReason, localTestPool, withRollback } from './dbTestSupport';
import { failExpiredSweeps, finishCollectionRun, refreshSweepHeartbeat, startCollectionRun } from './repository';
import { noticeDailyWindowCompleted, runIncremental } from './runs';

const day = '2026-12-04';
const now = new Date('2026-12-05T12:00:00Z');
const noRecords = () => new Response(null, { status: 204 });

describe('retomada de editais (banco local e PNCP simulado)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('a perda de heartbeat marca a varredura uma vez e impede uma finalização tardia', async () => {
    await withRollback(async (tx) => {
      const deadline = Date.now() + 60_000;
      const stalled = await startCollectionRun(tx, 'VARREDURA', deadline);
      const active = await startCollectionRun(tx, 'VARREDURA', deadline);
      await tx.update(tenderCollectionRuns).set({
        details: { heartbeatAt: '2020-01-01T00:00:00Z', deadlineAt: new Date(deadline).toISOString() },
      }).where(eq(tenderCollectionRuns.id, stalled));

      assert.equal(await refreshSweepHeartbeat(tx, active), true);
      const expired = await failExpiredSweeps(tx, localTestPool());
      assert.ok(expired.includes(stalled));
      assert.ok(!expired.includes(active));
      assert.ok(!(await failExpiredSweeps(tx, localTestPool())).includes(stalled));
      await finishCollectionRun(tx, stalled, {
        status: 'SUCESSO', requestCount: 0, recordsRead: 0, newCount: 0, updatedCount: 0,
        notificationCount: 0, errorCount: 0, details: {},
      });
      assert.equal(await refreshSweepHeartbeat(tx, stalled), false);
      const [saved] = await tx.select().from(tenderCollectionRuns).where(eq(tenderCollectionRuns.id, stalled));
      assert.equal(saved?.status, 'FALHA');
      assert.equal(saved?.details.errors?.[0]?.['kind'], 'watchdog');
    });
  });

  test('o reparo faz só as sete consultas pendentes mesmo com registros de outros recortes', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      const keys = ['publicacao', 'atualizacao'].flatMap((endpoint) => TENDER_MODALITY_IDS.map((modality) => `pncp/${endpoint}/${modality}/*`));
      const evidence = keys.map((key) => ({ key, from: day, to: day, completed: true }));
      await tx.insert(tenderCollectionRuns).values([
        { type: 'INCREMENTAL', status: 'PARCIAL', details: { operation: 'daily', source: 'pncp', coverage: 'municipal', queries: evidence.slice(0, 19) } },
        { type: 'INCREMENTAL', status: 'SUCESSO', details: { operation: 'history', source: 'pncp', coverage: 'national', queries: evidence.slice(19) } },
        { type: 'INCREMENTAL', status: 'SUCESSO', details: { operation: 'history', source: 'pncp', coverage: 'municipal', queries: evidence.slice(19).map((query) => ({ ...query, key: query.key.replace('*', 'RJ') })) } },
      ]);
      const sent: string[] = [];
      const { storage } = createMemoryStorage();
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, storage, now: () => now,
        noticesFetch: (url) => {
          sent.push(`pncp/${url.pathname.split('/').at(-1)}/${url.searchParams.get('codigoModalidadeContratacao')}/*`);
          return noRecords();
        },
      });
      context.config.coverage = 'municipal';
      const options = { historicalWindow: { from: day, to: day } };
      assert.equal(noticeDailyWindowCompleted(await runIncremental(context, options)), true);
      assert.deepEqual(sent, keys.slice(19));
      assert.equal(noticeDailyWindowCompleted(await runIncremental(context, options)), true);
      assert.equal(sent.length, 7);
    });
  });

  test('prazo gera resultado parcial sem chamadas ou erros HTTP', async () => {
    await withRollback(async (tx) => {
      const context = createTestCollectorContext(tx, { contractsFetch: noRecords, now: () => now });
      const outcome = await runIncremental(context, { deadlineAt: now.getTime() });
      assert.equal(outcome.skipped, false);
      assert.equal(outcome.status, 'PARCIAL');
      assert.equal(outcome.requestCount, 0);
      assert.equal(outcome.errorCount, 0);
      assert.equal(outcome.details['stoppedBy'], 'time');
      assert.equal(noticeDailyWindowCompleted(outcome), false);
    });
  });

  test('uma consulta municipal lenta cede lugar às outras e volta em dias no próximo reparo', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      let instant = now.getTime();
      const requests: Array<[string | undefined, string | null, string | null, string | null]> = [];
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, now: () => new Date(instant),
        noticesFetch: (url) => {
          const endpoint = url.pathname.split('/').at(-1);
          const modality = url.searchParams.get('codigoModalidadeContratacao');
          const from = url.searchParams.get('dataInicial');
          const to = url.searchParams.get('dataFinal');
          requests.push([endpoint, modality, from, to]);
          if (endpoint === 'publicacao' && modality === String(TENDER_MODALITY_IDS[0]) && from !== to) {
            instant += 5 * 60_000;
            const timeout = new Error('timeout');
            timeout.name = 'TimeoutError';
            throw timeout;
          }
          return noRecords();
        },
      });
      context.config.coverage = 'municipal';
      const options = { historicalWindow: { from: '2026-12-03', to: day } };
      const first = await runIncremental(context, options);
      assert.equal(first.skipped, false);
      assert.equal(first.status, 'PARCIAL');
      assert.equal(first.details['queryTimeLimits'], 1);
      assert.equal(first.errorCount, 0);
      assert.equal(requests.length, 26, 'a consulta lenta deixa as outras 25 passarem');

      requests.length = 0;
      assert.equal(noticeDailyWindowCompleted(await runIncremental(context, options)), true);
      assert.deepEqual(requests, [
        ['publicacao', String(TENDER_MODALITY_IDS[0]), '20261203', '20261203'],
        ['publicacao', String(TENDER_MODALITY_IDS[0]), '20261204', '20261204'],
      ]);
    });
  });

  test('consultas que não chegaram a rodar têm prioridade no ciclo seguinte', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      let instant = now.getTime();
      const modalities: Array<string | null> = [];
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, now: () => new Date(instant),
        noticesFetch: (url) => {
          modalities.push(url.searchParams.get('codigoModalidadeContratacao'));
          instant += 4 * 60_000;
          return noRecords();
        },
      });
      context.config.coverage = 'municipal';
      const first = await runIncremental(context, { deadlineAt: instant + 4 * 60_000 });
      assert.equal(first.skipped, false);
      assert.equal(first.status, 'PARCIAL');
      assert.deepEqual(modalities, [String(TENDER_MODALITY_IDS[0])]);

      const second = await runIncremental(context, { deadlineAt: instant + 4 * 60_000 });
      assert.equal(second.skipped, false);
      assert.equal(second.status, 'PARCIAL');
      assert.deepEqual(modalities, TENDER_MODALITY_IDS.slice(0, 2).map(String));
    });
  });

  test('pagina inconsistente divide apenas a janela afetada e confirma as duas partes', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      const sent: Array<[string | undefined, string | null, string | null]> = [];
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, now: () => now,
        noticesFetch: (url) => {
          const request = [url.pathname.split('/').at(-1), url.searchParams.get('dataInicial'), url.searchParams.get('dataFinal')] as const;
          sent.push([...request]);
          if (request[0] === 'publicacao' && request[1] !== request[2]) {
            return Response.json({ data: [], totalRegistros: 1, totalPaginas: 1, numeroPagina: 1, paginasRestantes: 0 });
          }
          return noRecords();
        },
      });
      context.config.pncp.modalities = [6];
      const outcome = await runIncremental(context, { historicalWindow: { from: '2026-12-03', to: day } });
      assert.equal(outcome.skipped, false);
      assert.equal(outcome.details['paginationSplits'], 1);
      assert.equal(noticeDailyWindowCompleted(outcome), true);
      assert.deepEqual(sent, [
        ['publicacao', '20261203', '20261204'], ['publicacao', '20261203', '20261203'],
        ['publicacao', '20261204', '20261204'], ['atualizacao', '20261203', '20261204'],
      ]);
    });
  });
});
