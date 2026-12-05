import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { tenderCollectionRuns } from '../db/schema';
import { TENDER_MODALITY_IDS } from '../domains';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { closeLocalTestDatabase, createTestCollectorContext, databaseTestsSkipReason, withRollback } from './dbTestSupport';
import { noticeDailyWindowCompleted, runIncremental } from './runs';

const day = '2026-12-04';
const now = new Date('2026-12-05T12:00:00Z');
const noRecords = () => new Response(null, { status: 204 });

describe('retomada de editais (banco local e PNCP simulado)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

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
