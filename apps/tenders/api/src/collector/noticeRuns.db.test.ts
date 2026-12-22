import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { tenderCollectionRuns, tenderNotices } from '../db/schema';
import { TENDER_MODALITY_IDS } from '../domains';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { readSearchCoverage } from '../services/searchCoverage';
import { closeLocalTestDatabase, createTestCollectorContext, databaseTestsSkipReason, localTestPool, withRollback } from './dbTestSupport';
import { recordedQueryWindows } from './queryWindows';
import { failExpiredSweeps, finishCollectionRun, refreshSweepHeartbeat, startCollectionRun } from './repository';
import { noticeDailyWindowCompleted, runIncremental, runNoticesBackfill } from './runs';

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

  test('a carga histórica retoma uma janela com página gravada, sem duplicar editais ou gerar avisos', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      const records = [1, 2].map((index) => ({
        numeroControlePNCP: `TESTE-CARGA-HISTORICA-${index}`,
        orgaoEntidade: { esferaId: 'M' }, unidadeOrgao: { ufSigla: 'SC' }, modalidadeId: 6,
        objetoCompra: `Edital fictício ${index}`, dataEncerramentoProposta: '2026-12-04T13:00:00',
      }));
      const findNotices = () => tx.select({ id: tenderNotices.id, control: tenderNotices.pncpControlNumber })
        .from(tenderNotices).where(inArray(tenderNotices.pncpControlNumber, records.map((record) => record.numeroControlePNCP)));
      const sent: string[] = [];
      let interrupted = true;
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, now: () => now, storage: createMemoryStorage().storage,
        noticesFetch: (url) => {
          const endpoint = url.pathname.split('/').at(-1);
          const page = Number(url.searchParams.get('pagina'));
          sent.push(`${endpoint}/${page}`);
          if (endpoint === 'atualizacao') return noRecords();
          if (page === 2 && interrupted) return new Response(null, { status: 400 });
          return Response.json({ data: [records[page - 1]], totalRegistros: 2, totalPaginas: 2, numeroPagina: page, paginasRestantes: 2 - page });
        },
      });
      context.config.coverage = 'national';
      context.config.pncp.modalities = [6];
      context.config.pncp.states = ['SC'];
      context.config.pncp.historyFrom = day;
      const deadline = now.getTime() + 30 * 60_000;
      const first = await runNoticesBackfill(context, deadline);
      assert.equal(first.skipped, false);
      assert.equal(first.status, 'PARCIAL');
      assert.equal(first.notificationCount, 0);
      assert.deepEqual(recordedQueryWindows(first.details).map(({ key, completed }) => [key, completed]), [
        ['pncp/publicacao/6/SC', false], ['pncp/atualizacao/6/SC', true],
      ]);
      const firstPage = await findNotices();
      assert.deepEqual(firstPage.map(({ control }) => control), [records[0]!.numeroControlePNCP]);
      assert.deepEqual(sent, ['publicacao/1', 'publicacao/2', 'atualizacao/1']);

      interrupted = false;
      sent.length = 0;
      const resumed = await runNoticesBackfill(context, deadline);
      assert.equal(resumed.skipped, false);
      assert.equal(noticeDailyWindowCompleted(resumed), true);
      assert.equal(resumed.newCount, 1);
      assert.equal(resumed.notificationCount, 0);
      assert.deepEqual(sent, ['publicacao/1', 'publicacao/2']);
      const saved = await findNotices();
      assert.equal(saved.length, 2);
      assert.deepEqual(saved.find(({ control }) => control === records[0]!.numeroControlePNCP), firstPage[0]);

      sent.length = 0;
      assert.equal(noticeDailyWindowCompleted(await runNoticesBackfill(context, deadline)), true);
      assert.deepEqual(sent, []);
    });
  });

  test('cobertura usa período, modalidade, esfera e o recorte efetivo de UF e município', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      const scope = { dataset: 'notices', sphere: 'M', municipalities: ['4206009'], year: 2024, modalities: [6] } as const;
      const coverage = async (changes: Partial<Parameters<typeof readSearchCoverage>[1]> = {}) =>
        (await readSearchCoverage(tx, { ...scope, ...changes }, now)).sources[0]!;
      const complete = (key: string, from: string, to: string) => ({ key: `pncp/${key}`, from, to, completed: true });
      const save = (coverage: string, queries: ReturnType<typeof complete>[]) => tx.insert(tenderCollectionRuns).values({
        type: 'INCREMENTAL', status: 'PARCIAL', finishedAt: now.toISOString(), details: { source: 'pncp', coverage, queries },
      });
      assert.equal((await coverage()).status, 'unknown');
      await save('municipal', [complete('publicacao/6/*', '2026-12-01', day)]);
      assert.equal((await coverage()).status, 'pending');
      await save('municipal', [
        complete('publicacao/6/*', '2024-01-01', '2024-07-31'),
        complete('atualizacao/6/SC', '2024-01-01', '2024-12-31'),
        complete('publicacao/6/PR', '2024-08-01', '2024-12-31'),
        complete('publicacao/8/SC', '2024-08-01', '2024-12-31'),
      ]);
      await save('E', [complete('publicacao/6/*', '2024-08-01', '2024-12-31')]);
      assert.equal((await coverage()).status, 'partial');
      assert.equal((await coverage({ states: ['PR'] })).status, 'unknown');
      assert.equal((await coverage({ publishedFrom: '2024-06-01', publishedTo: '2024-07-31' })).status, 'verified');
      await save('national', [complete('publicacao/6/SC', '2024-08-01', '2024-12-31')]);
      const verified = await coverage({ states: ['SC', 'PR'] });
      assert.equal(verified.status, 'verified');
      assert.ok(verified.confirmedAt);
      assert.deepEqual(verified.period, { from: '2024-01-01', to: '2024-12-31' });
      assert.equal((await coverage({ municipalities: [] })).status, 'partial');
      assert.equal((await coverage({ municipalities: [], states: ['SC', 'PR'] })).status, 'partial');
      assert.equal((await coverage({ modalities: [6, 8] })).status, 'partial');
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

  test('o dia corrente com paginação inconsistente fica provisório e não impede a conclusão', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      const today = '20261205';
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, now: () => now,
        noticesFetch: (url) => url.pathname.endsWith('/atualizacao') && url.searchParams.get('dataFinal') === today
          ? Response.json({ data: [], totalRegistros: 1, totalPaginas: 1, numeroPagina: 1, paginasRestantes: 0 })
          : noRecords(),
      });
      context.config.pncp.modalities = [6];
      const outcome = await runIncremental(context);
      assert.equal(outcome.skipped, false);
      assert.equal(outcome.status, 'SUCESSO');
      assert.equal(outcome.details['provisionalWindows'], 1);
      assert.equal(outcome.details['paginationRetries'], undefined);
      assert.equal(noticeDailyWindowCompleted(outcome), true);
      const provisional = recordedQueryWindows(outcome.details).filter((window) => window.provisional);
      assert.deepEqual(provisional.map(({ from, to, completed }) => [from, to, completed]), [['2026-12-05', '2026-12-05', false]]);
    });
  });

  test('o dia anterior com paginação inconsistente é lido de novo e, se continuar, fica pendente', async () => {
    await withRollback(async (tx) => {
      await tx.delete(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'INCREMENTAL'));
      let yesterdayReads = 0;
      const context = createTestCollectorContext(tx, {
        contractsFetch: noRecords, now: () => now,
        noticesFetch: (url) => {
          if (!url.pathname.endsWith('/atualizacao') || url.searchParams.get('dataInicial') !== '20261204') return noRecords();
          if (url.searchParams.get('dataFinal') === '20261204') yesterdayReads += 1;
          return Response.json({ data: [], totalRegistros: 1, totalPaginas: 1, numeroPagina: 1, paginasRestantes: 0 });
        },
      });
      context.config.pncp.modalities = [6];
      const outcome = await runIncremental(context);
      assert.equal(outcome.skipped, false);
      assert.equal(outcome.details['paginationRetries'], 2);
      assert.equal(outcome.details['provisionalWindows'], undefined);
      assert.equal(yesterdayReads, 3);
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
