import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForCollectorLock } from './lockWait';
import { COLLECTOR_LOCK_BUSY, type RunOutcome } from './runs';

const busy: RunOutcome = { skipped: true, reason: COLLECTOR_LOCK_BUSY };
const done = { skipped: false, runId: 1 } as unknown as RunOutcome;

function clock() {
  let at = 0;
  const pauses: number[] = [];
  return { now: () => at, pause: async (ms: number) => { pauses.push(ms); at += ms; }, pauses };
}

test('espera a trava e roda quando ela fica livre', async () => {
  const time = clock();
  const outcomes = [busy, busy, done];
  const outcome = await waitForCollectorLock(async () => outcomes.shift()!, { maxMs: 600_000, intervalMs: 15_000, ...time });
  assert.equal(outcome, done);
  assert.deepEqual(time.pauses, [15_000, 15_000]);
});

test('desiste no fim da espera e devolve a etapa pulada', async () => {
  const time = clock();
  const outcome = await waitForCollectorLock(async () => busy, { maxMs: 60_000, intervalMs: 15_000, ...time });
  assert.equal(outcome, busy);
  assert.equal(time.pauses.length, 4);
});

test('sem espera, tenta uma vez; outro motivo de pulo não espera', async () => {
  const time = clock();
  assert.equal(await waitForCollectorLock(async () => busy, { maxMs: 0, ...time }), busy);
  const other: RunOutcome = { skipped: true, reason: 'sem janela' };
  assert.equal(await waitForCollectorLock(async () => other, { maxMs: 600_000, ...time }), other);
  assert.deepEqual(time.pauses, []);
});
