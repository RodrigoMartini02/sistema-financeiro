import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { inArray } from 'drizzle-orm';
import { tenderCollectionJobs } from '../db/schema';
import { readCollectionSourceStates, recordCollectionSourcePause } from './collectionSourceState';
import type { TendersDb } from './database';
import { closeLocalTestDatabase, databaseTestsSkipReason, withRollback } from './dbTestSupport';
import {
  completeCollectionJob,
  enqueueCollectionJobs,
  failCollectionJob,
  JobFailureCause,
  reserveCollectionJobs,
  setCollectionSourcePaused,
} from './jobQueue';
import { superviseCollectionQueue } from './queueSupervisor';

// Precisa das migrations 0032 e 0042 no banco local de testes (plano .plans/supervisor-com-autocorrecao.md).

const now = new Date('2030-06-01T12:00:00Z');
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const settings = { failuresToPause: 2 };

async function enqueue(db: TendersDb, source: string, municipalities: readonly string[], maxAttempts = 1) {
  await enqueueCollectionJobs(db, municipalities.map((municipality) => ({
    kind: 'FONTE_MUNICIPAL' as const, source, slice: { municipality, year: 2029 }, priority: 300, maxAttempts,
  })));
}

/** Reserva até `count` tarefas livres da fonte. */
async function reserve(db: TendersDb, source: string, at: Date, count: number) {
  return reserveCollectionJobs(db, { worker: 'w-teste', now: at, kind: 'FONTE_MUNICIPAL', source, limit: count });
}

async function states(db: TendersDb, ids: readonly number[]) {
  const rows = await db.select({ id: tenderCollectionJobs.id, state: tenderCollectionJobs.state, details: tenderCollectionJobs.details })
    .from(tenderCollectionJobs).where(inArray(tenderCollectionJobs.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

describe('supervisor com autocorreção', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('pausa a fonte que só falha, testa com uma tarefa real e retoma devolvendo o surto', async () => {
    await withRollback(async (tx) => {
      const source = 'tce-canario-teste';
      await enqueue(tx, source, ['1100015', '1100023', '1100031']);
      const failed = await reserve(tx, source, now, 2);
      for (const job of failed) assert.ok(await failCollectionJob(tx, job, now, new Error('HTTP 404'), { retryable: false }));

      const paused = await superviseCollectionQueue(tx, { now, repair: true, settings });
      assert.ok(paused.some((problem) => problem.type === 'source-paused' && problem.source === source));
      assert.equal((await readCollectionSourceStates(tx))?.get(source)?.pauseOrigin, 'supervisor');

      // Antes da hora, nada sai; depois de 1 h, sai uma tarefa de teste.
      await superviseCollectionQueue(tx, { now: later(30), repair: true, settings });
      assert.deepEqual(await reserve(tx, source, later(30), 5), []);
      await superviseCollectionQueue(tx, { now: later(61), repair: true, settings });
      const [canary] = await reserve(tx, source, later(62), 5);
      assert.ok(canary, 'o canário sai da pausa');
      assert.ok(await completeCollectionJob(tx, canary, later(63)));

      const resumed = await superviseCollectionQueue(tx, { now: later(70), repair: true, settings });
      assert.ok(resumed.some((problem) => problem.type === 'source-resumed' && problem.source === source && problem.requeued === 2));
      const rows = await states(tx, failed.map((job) => job.id));
      for (const job of failed) {
        assert.equal(rows.get(job.id)?.state, 'PENDENTE');
        assert.equal(rows.get(job.id)?.details['autoRequeues'], 1);
      }
      assert.equal((await readCollectionSourceStates(tx))?.get(source)?.pauseOrigin, null);
    });
  });

  test('o canário que falha volta à pausa e o próximo teste espera o dobro', async () => {
    await withRollback(async (tx) => {
      const source = 'tce-canario-falho-teste';
      await enqueue(tx, source, ['1100049', '1100056', '1100064'], 5);
      for (const job of await reserve(tx, source, now, 2)) {
        await failCollectionJob(tx, { ...job, attempts: job.maxAttempts }, now, new Error('HTTP 404'), { retryable: false });
      }
      await superviseCollectionQueue(tx, { now, repair: true, settings });
      await superviseCollectionQueue(tx, { now: later(61), repair: true, settings });
      const [canary] = await reserve(tx, source, later(62), 5);
      assert.ok(canary);
      assert.equal((await failCollectionJob(tx, canary, later(63), new Error('HTTP 404'), { retryable: true }))?.state, 'AGUARDANDO');

      const problems = await superviseCollectionQueue(tx, { now: later(70), repair: true, settings });
      const failure = problems.find((problem) => problem.type === 'source-canary-failed');
      assert.ok(failure && failure.type === 'source-canary-failed' && failure.failures === 1);
      assert.equal(failure.nextCanaryAt, later(70 + 120).toISOString());
      assert.equal((await states(tx, [canary.id])).get(canary.id)?.state, 'PAUSADA');
    });
  });

  test('a pausa manual nunca volta sozinha', async () => {
    await withRollback(async (tx) => {
      const source = 'diario-manual-teste';
      await enqueue(tx, source, ['1100072']);
      assert.equal(await setCollectionSourcePaused(tx, source, true, now), 1);
      await recordCollectionSourcePause(tx, source, { origin: 'manual', pausedAt: now.toISOString(), nextCanaryAt: null }, now);
      await superviseCollectionQueue(tx, { now: later(25 * 60), repair: true, settings });
      assert.deepEqual(await reserve(tx, source, later(25 * 60), 5), []);
      const observed = await superviseCollectionQueue(tx, { now: later(25 * 60), repair: false, settings });
      assert.ok(observed.some((problem) => problem.type === 'source-held' && problem.source === source && problem.origin === 'manual'));
    });
  });

  test('a queda nativa volta à fila uma vez só; o painel não escreve', async () => {
    await withRollback(async (tx) => {
      const source = 'tce-queda-teste';
      await enqueue(tx, source, ['1100080']);
      const [job] = await reserve(tx, source, now, 1);
      assert.ok(job);
      await failCollectionJob(tx, job, now, new Error('saiu com código 3221226505'), { retryable: true, failureCause: JobFailureCause.NativeCrash });
      assert.equal((await states(tx, [job.id])).get(job.id)?.details['failureCause'], JobFailureCause.NativeCrash);

      await superviseCollectionQueue(tx, { now: later(1), repair: false });
      assert.equal((await states(tx, [job.id])).get(job.id)?.state, 'FALHOU', 'o painel só lê');

      const problems = await superviseCollectionQueue(tx, { now: later(2), repair: true });
      assert.ok(problems.some((problem) => problem.type === 'jobs-requeued' && problem.sources.includes(source)));
      const [again] = await reserve(tx, source, later(3), 1);
      assert.ok(again);
      await failCollectionJob(tx, again, later(4), new Error('saiu com código 3221226505'), { retryable: true, failureCause: JobFailureCause.NativeCrash });
      await superviseCollectionQueue(tx, { now: later(5), repair: true });
      assert.equal((await states(tx, [job.id])).get(job.id)?.state, 'FALHOU', 'a segunda queda fica parada');
    });
  });
});
