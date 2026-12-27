import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { closeLocalTestDatabase, databaseTestsSkipReason, withRollback } from './dbTestSupport';
import {
  COLLECTION_JOB_PRIORITY,
  collectionJobExists,
  collectionJobKey,
  completeCollectionJob,
  countDueCollectionJobs,
  deferCollectionJob,
  deferCollectionSource,
  enqueueCollectionJobs,
  failCollectionJob,
  heartbeatCollectionJob,
  nextDueCollectionJobAt,
  openCollectionJobs,
  releaseStalledCollectionJobs,
  reserveCollectionJob,
  reserveCollectionJobs,
  runningCollectionJobs,
  setCollectionSourcePaused,
} from './jobQueue';
import { coverageSummary, plannedCoverageRows, recordCoverage, seedCoverage } from './coverageMap';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import { DeferredJobError, defaultRunnerLimits, PermanentJobError, runCollectionQueue, SourceUnavailableJobError, type JobBatchItem } from './jobRunner';

// Precisa da migration 0032 no banco local de testes.

const now = new Date('2030-06-01T12:00:00Z');
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

describe('fila da coleta', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('a demanda conta só as tarefas reserváveis vencidas e acha a tarefa pela chave', async () => {
    await withRollback(async (tx) => {
      const before = await countDueCollectionJobs(tx, now);
      const due = { kind: 'FONTE_MUNICIPAL' as const, source: 'tce-demanda-teste', slice: { year: 2029 }, priority: 300 };
      await enqueueCollectionJobs(tx, [
        due,
        { kind: 'FONTE_MUNICIPAL', source: 'tce-demanda-teste', slice: { year: 2028 }, priority: 300, notBefore: later(60) },
        { kind: 'FONTE_MUNICIPAL', source: 'tce-pausada-teste', slice: { year: 2029 }, priority: 300 },
      ]);
      await setCollectionSourcePaused(tx, 'tce-pausada-teste', true, now);
      assert.equal(await countDueCollectionJobs(tx, now), before + 1);
      assert.equal(await collectionJobExists(tx, collectionJobKey(due.kind, due.source, due.slice)), true);
      assert.equal(await collectionJobExists(tx, collectionJobKey('PNCP_DIARIA', 'pncp-teste', { day: '2030-12-31' })), false);
    });
  });

  test('enfileirar duas vezes a mesma chave cria uma tarefa só', async () => {
    await withRollback(async (tx) => {
      const job = { kind: 'PNCP_DIARIA' as const, source: 'pncp-teste', slice: { day: '2030-05-31' }, priority: 0 };
      assert.equal(await enqueueCollectionJobs(tx, [job, { ...job, priority: 10 }]), 1);
      assert.equal(await enqueueCollectionJobs(tx, [job]), 0);
    });
  });

  test('as tarefas abertas são as livres, as que esperam nova tentativa e as que rodam, só do tipo pedido', async () => {
    await withRollback(async (tx) => {
      const source = 'tce-abertas-teste';
      const municipal = (year: number, priority: number, extra: { notBefore?: Date } = {}) =>
        ({ kind: 'FONTE_MUNICIPAL' as const, source, slice: { municipality: '2111300', year }, priority, ...extra });
      await enqueueCollectionJobs(tx, [
        municipal(2026, 1), municipal(2025, 2), municipal(2024, 3), municipal(2023, 4), municipal(2022, 5, { notBefore: later(60) }),
        { kind: 'PNCP_DIARIA', source, slice: { day: '2030-06-01' }, priority: 0, notBefore: later(60) },
      ]);
      const [running, done, failed, waiting] = await reserveCollectionJobs(tx, { worker: 'w1', now, kind: 'FONTE_MUNICIPAL', source, limit: 4 });
      assert.ok(running && done && failed && waiting);
      assert.ok(await completeCollectionJob(tx, done, now));
      assert.equal((await failCollectionJob(tx, failed, now, new Error('recorte inválido'), { retryable: false }))?.state, 'FALHOU');
      assert.equal((await failCollectionJob(tx, waiting, now, new Error('HTTP 503'), { retryable: true }))?.state, 'AGUARDANDO');
      const open = (await openCollectionJobs(tx, 'FONTE_MUNICIPAL')).filter((job) => job.source === source);
      assert.deepEqual(open.map((job) => job.slice.year).sort(), [2022, 2023, 2026]);
      assert.ok(open.every((job) => job.kind === 'FONTE_MUNICIPAL' && job.key === collectionJobKey(job.kind, job.source, job.slice)));
    });
  });

  test('reserva pela prioridade, respeita a espera e pula fontes no limite', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [
        { kind: 'DIARIO_COLETA', source: 'diario-teste', slice: { state: 'PR', year: 2021 }, priority: COLLECTION_JOB_PRIORITY.history },
        { kind: 'PNCP_DIARIA', source: 'pncp-teste', slice: { day: '2030-05-31' }, priority: COLLECTION_JOB_PRIORITY.pncpDaily },
        { kind: 'PNCP_DIARIA', source: 'pncp-teste', slice: { day: '2030-06-01' }, priority: 0, notBefore: later(60) },
      ]);
      const first = await reserveCollectionJob(tx, { worker: 'w1', now });
      assert.equal(first?.source, 'pncp-teste');
      assert.equal(first?.state, 'EXECUTANDO');
      assert.equal(first?.attempts, 1);
      assert.equal(await reserveCollectionJob(tx, { worker: 'w2', now, busySources: ['diario-teste'] }), null);
      assert.equal((await reserveCollectionJob(tx, { worker: 'w2', now }))?.source, 'diario-teste');
      assert.deepEqual((await runningCollectionJobs(tx)).filter((row) => row.source.endsWith('-teste'))
        .map((row) => [row.source, row.kind, row.running]).sort(),
      [['diario-teste', 'DIARIO_COLETA', 1], ['pncp-teste', 'PNCP_DIARIA', 1]]);
    });
  });

  test('a falha passageira volta à fila depois da espera; a tarefa concluída sai da fila', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [{ kind: 'FONTE_MUNICIPAL', source: 'tce-teste', slice: { year: 2025 }, priority: 300 }]);
      const job = await reserveCollectionJob(tx, { worker: 'w1', now });
      assert.ok(job);
      assert.equal((await failCollectionJob(tx, job, now, new Error('HTTP 503'), { retryable: true }))?.state, 'AGUARDANDO');
      assert.equal(await reserveCollectionJob(tx, { worker: 'w1', now: later(1) }), null);
      const retry = await reserveCollectionJob(tx, { worker: 'w1', now: later(6) });
      assert.equal(retry?.attempts, 2);
      assert.ok(retry && await completeCollectionJob(tx, retry, later(7), { details: { records: 12 } }));
      assert.equal(await reserveCollectionJob(tx, { worker: 'w1', now: later(600) }), null);
    });
  });

  test('a tarefa adiada volta à fila em 15 minutos sem gastar tentativa', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [{ kind: 'DIARIO_PUBLICACAO', source: 'diarios-teste', slice: { state: 'AC' }, priority: 100 }]);
      const job = await reserveCollectionJob(tx, { worker: 'w1', now });
      assert.equal(job?.attempts, 1);
      assert.ok(job);
      const deferral = await deferCollectionJob(tx, job, now, new Error('trava ocupada'));
      assert.equal(deferral?.state, 'AGUARDANDO');
      assert.equal(await deferCollectionJob(tx, job, now, new Error('de novo')), null);
      assert.equal(await reserveCollectionJob(tx, { worker: 'w1', now: later(14) }), null);
      const retry = await reserveCollectionJob(tx, { worker: 'w1', now: later(15) });
      assert.equal(retry?.attempts, 1);
    });
  });

  test('o próximo vencimento considera só tarefas reserváveis dos tipos atendidos', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [
        { kind: 'DIARIO_PUBLICACAO', source: 'vencimento-teste', slice: { state: 'AC' }, priority: 100, notBefore: later(15) },
        { kind: 'FONTE_MUNICIPAL', source: 'vencimento-teste', slice: { year: 2030 }, priority: 300, notBefore: later(5) },
      ]);
      const publication = await nextDueCollectionJobAt(tx, ['DIARIO_PUBLICACAO']);
      assert.ok(publication && publication.getTime() <= later(15).getTime());
      assert.equal(await nextDueCollectionJobAt(tx, []), null);
    });
  });

  test('a tarefa sem batimento volta à fila e o executor antigo perde a posse', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [{ kind: 'DIARIO_PUBLICACAO', source: 'diario-teste', priority: 100 }]);
      const job = await reserveCollectionJob(tx, { worker: 'w1', now });
      assert.ok(job);
      assert.ok(await heartbeatCollectionJob(tx, job, later(5)));
      const released = await releaseStalledCollectionJobs(tx, later(40), 30 * 60_000);
      assert.deepEqual(released.filter((item) => item.id === job.id).map((item) => item.state), ['AGUARDANDO']);
      assert.equal(await heartbeatCollectionJob(tx, job, later(41)), false);
      assert.equal(await completeCollectionJob(tx, job, later(41)), false);
    });
  });

  test('a fonte fora do ar adia as tarefas não iniciadas dela e não mexe nas outras fontes', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [
        { kind: 'FONTE_MUNICIPAL', source: 'fora-teste', slice: { year: 2030, municipality: '1' }, priority: 300 },
        { kind: 'FONTE_MUNICIPAL', source: 'fora-teste', slice: { year: 2030, municipality: '2' }, priority: 300, notBefore: later(600) },
        { kind: 'FONTE_MUNICIPAL', source: 'no-ar-teste', slice: { year: 2030 }, priority: 300 },
      ]);
      assert.equal(await deferCollectionSource(tx, 'fora-teste', later(60), now), 1);
      assert.equal((await reserveCollectionJob(tx, { worker: 'w1', now }))?.source, 'no-ar-teste');
      assert.equal(await reserveCollectionJob(tx, { worker: 'w1', now }), null);
      assert.equal((await reserveCollectionJob(tx, { worker: 'w1', now: later(61) }))?.source, 'fora-teste');
    });
  });

  test('pausar a fonte tira as tarefas da fila até retomar', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [{ kind: 'DIARIO_COLETA', source: 'bloqueada-teste', priority: 100 }]);
      assert.equal(await setCollectionSourcePaused(tx, 'bloqueada-teste', true, now), 1);
      assert.equal(await reserveCollectionJob(tx, { worker: 'w1', now, kinds: ['DIARIO_COLETA'] }), null);
      assert.equal(await setCollectionSourcePaused(tx, 'bloqueada-teste', false, now), 1);
      assert.equal((await reserveCollectionJob(tx, { worker: 'w1', now, kinds: ['DIARIO_COLETA'] }))?.source, 'bloqueada-teste');
    });
  });
});

describe('executor da fila', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('roda as tarefas prontas, grava a cobertura e para quando a fila esvazia', async () => {
    await withRollback(async (tx) => {
      const roraima = IBGE_MUNICIPALITIES.find((city) => city.state === 'RR');
      assert.ok(roraima);
      await enqueueCollectionJobs(tx, [
        { kind: 'DIARIO_COLETA', source: 'boa-teste', slice: { year: 2030 }, priority: 1 },
        { kind: 'DIARIO_COLETA', source: 'quebrada-teste', slice: { year: 2030 }, priority: 1 },
      ]);
      const summary = await runCollectionQueue({
        db: tx,
        worker: 'teste',
        limits: { ...defaultRunnerLimits(2), minFreeMemoryBytes: 0 },
        signal: new AbortController().signal,
        now: () => now,
        freeMemory: () => 8 * 1024 ** 3,
        pollMs: 5,
        exitWhenIdle: true,
        handlers: {
          DIARIO_COLETA: async (job) => {
            if (job.source === 'quebrada-teste') throw new PermanentJobError('formato novo');
            return { coverage: [{ source: 'boa-teste', municipalityCodes: [roraima.code], status: 'EM_DIA', collectedThrough: '2030-05-31' }] };
          },
        },
      });
      assert.deepEqual(summary, { completed: 1, failed: 1, deferred: 0, lost: 0 });
      const covered = (await coverageSummary(tx)).find((row) => row.source === 'boa-teste');
      assert.equal(covered?.municipalities, 1);
    });
  });

  test('fonte fora do ar: adia sem gastar tentativa, segura a fonte e deixa as outras trabalharem', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [
        { kind: 'DIARIO_COLETA', source: 'fora-teste', slice: { year: 2030, month: '2030-01' }, priority: 1 },
        { kind: 'DIARIO_COLETA', source: 'fora-teste', slice: { year: 2030, month: '2030-02' }, priority: 1 },
        { kind: 'DIARIO_COLETA', source: 'no-ar-teste', slice: { year: 2030 }, priority: 2 },
      ]);
      const ran: string[] = [];
      // O relógio fica parado: a rodada para quando a outra fonte termina, em vez de esperar a fonte fora do ar voltar.
      const stop = new AbortController();
      const summary = await runCollectionQueue({
        db: tx,
        worker: 'teste',
        limits: { ...defaultRunnerLimits(1), minFreeMemoryBytes: 0 },
        signal: stop.signal,
        now: () => now,
        freeMemory: () => 8 * 1024 ** 3,
        pollMs: 5,
        exitWhenIdle: true,
        handlers: {
          DIARIO_COLETA: async (job) => {
            ran.push(job.source);
            if (job.source === 'fora-teste') throw new SourceUnavailableJobError('HTTP 503');
            setImmediate(() => stop.abort());
            return {};
          },
        },
      });
      assert.deepEqual(ran, ['fora-teste', 'no-ar-teste']);
      assert.deepEqual(summary, { completed: 1, failed: 0, deferred: 1, lost: 0 });
      const waiting = await reserveCollectionJob(tx, { worker: 'w1', now: later(16) });
      assert.equal(waiting?.source, 'fora-teste');
      assert.equal(waiting?.attempts, 1);
    });
  });
});

describe('freio de disco', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('com o disco abaixo do mínimo, o download de diário espera e o arquivador roda', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [
        { kind: 'DIARIO_COLETA', source: 'download-teste', slice: { year: 2030 }, priority: 1 },
        { kind: 'DIARIO_COLETA', source: 'arquivo-teste', slice: { day: '2030-06-01' }, priority: 2 },
      ]);
      const ran: string[] = [];
      const events: string[] = [];
      const stop = new AbortController();
      await runCollectionQueue({
        db: tx,
        worker: 'teste',
        limits: { ...defaultRunnerLimits(2), minFreeMemoryBytes: 0 },
        signal: stop.signal,
        now: () => now,
        freeMemory: () => 8 * 1024 ** 3,
        pollMs: 5,
        exitWhenIdle: true,
        diskGuard: { freeBytes: async () => 1024 ** 3, minFreeBytes: 10 * 1024 ** 3, sources: ['download-teste'] },
        onEvent: (event) => { if (event.type === 'disk-low') events.push(`low=${event.low}`); },
        handlers: {
          DIARIO_COLETA: async (job) => {
            ran.push(job.source);
            setImmediate(() => stop.abort());
            return {};
          },
        },
      });
      assert.deepEqual(ran, ['arquivo-teste']);
      assert.deepEqual(events, ['low=true']);
      const waiting = await reserveCollectionJob(tx, { worker: 'w1', now });
      assert.equal(waiting?.source, 'download-teste', 'o download continua na fila');
    });
  });
});

describe('lote de tarefas', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('reserva as tarefas vencidas do mesmo tipo e da mesma fonte, até o limite', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [
        ...[1, 2, 3].map((year) => ({ kind: 'FONTE_MUNICIPAL' as const, source: 'lote-teste', slice: { municipality: '1100015', year: 2030 + year }, priority: 1 })),
        { kind: 'FONTE_MUNICIPAL', source: 'outra-teste', slice: { municipality: '1100015', year: 2031 }, priority: 1 },
      ]);
      const reserved = await reserveCollectionJobs(tx, { worker: 'w1', now, kind: 'FONTE_MUNICIPAL', source: 'lote-teste', limit: 2 });
      assert.equal(reserved.length, 2);
      assert.ok(reserved.every((job) => job.source === 'lote-teste' && job.state === 'EXECUTANDO'));
      assert.ok(reserved[0]!.id < reserved[1]!.id);
      const rest = await reserveCollectionJobs(tx, { worker: 'w2', now, kind: 'FONTE_MUNICIPAL', source: 'lote-teste', limit: 5 });
      assert.equal(rest.length, 1);
    });
  });

  test('o executor junta as tarefas da fonte num lote e fecha cada uma pelo resultado dela', async () => {
    await withRollback(async (tx) => {
      await enqueueCollectionJobs(tx, [1, 2, 3].map((year) => (
        { kind: 'FONTE_MUNICIPAL' as const, source: 'lote-teste', slice: { municipality: '1100015', year: 2030 + year }, priority: 1 })));
      const batches: number[] = [];
      const summary = await runCollectionQueue({
        db: tx,
        worker: 'teste',
        limits: { ...defaultRunnerLimits(2), minFreeMemoryBytes: 0 },
        signal: new AbortController().signal,
        now: () => now,
        freeMemory: () => 8 * 1024 ** 3,
        pollMs: 5,
        exitWhenIdle: true,
        handlers: {},
        batchHandlers: {
          FONTE_MUNICIPAL: {
            size: 25,
            run: async (jobs) => {
              batches.push(jobs.length);
              const byYear = new Map(jobs.map((job) => [job.slice.year, job.id]));
              return new Map<number, JobBatchItem>([
                [byYear.get(2031)!, { ok: true, result: {} }],
                [byYear.get(2032)!, { ok: false, error: new DeferredJobError('trava ocupada') }],
                [byYear.get(2033)!, { ok: false, error: new PermanentJobError('recorte quebrado') }],
              ]);
            },
          },
        },
      });
      assert.deepEqual(batches, [3]);
      assert.deepEqual(summary, { completed: 1, failed: 1, deferred: 1, lost: 0 });
    });
  });
});

describe('mapa de cobertura', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('semear é idempotente e a data coletada só avança', async () => {
    await withRollback(async (tx) => {
      const cities = IBGE_MUNICIPALITIES.filter((city) => city.state === 'RR');
      const rows = plannedCoverageRows(cities).filter((row) => row.source === 'pncp');
      await seedCoverage(tx, rows);
      assert.equal(await seedCoverage(tx, rows), 0);
      const codes = cities.slice(0, 2).map((city) => city.code);
      await recordCoverage(tx, { source: 'pncp', municipalityCodes: codes, status: 'EM_DIA', collectedThrough: '2030-05-31', now });
      await recordCoverage(tx, { source: 'pncp', municipalityCodes: codes, status: 'EM_DIA', collectedThrough: '2030-05-01', now });
      const upToDate = (await coverageSummary(tx)).find((row) => row.source === 'pncp' && row.status === 'EM_DIA');
      assert.equal(upToDate?.collectedThrough, '2030-05-31');
    });
  });
});
