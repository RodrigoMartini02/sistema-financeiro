import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { monitorSweepWorker } from './sweepSupervisor';

function child(script: string) {
  return spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true });
}

test('força a saída somente do filho monitorado ao atingir o prazo', async () => {
  const worker = child('process.send({runId:41}); setInterval(() => process.send({runId:41}), 50)');
  const other = child('setInterval(() => {}, 1000)');
  try {
    const result = await monitorSweepWorker(worker, Date.now() + 1_100, 5_000);
    assert.equal(result.runId, 41);
    assert.match(result.failure ?? '', /prazo/);
    assert.notEqual(result.code, 0);
    assert.equal(other.killed, false);
  } finally {
    worker.kill();
    other.kill();
  }
});

test('interrompe o filho que deixa de enviar heartbeat antes do prazo', async () => {
  const worker = child('process.send({runId:42}); setInterval(() => {}, 1000)');
  try {
    const result = await monitorSweepWorker(worker, Date.now() + 5_000, 1_100);
    assert.equal(result.runId, 42);
    assert.match(result.failure ?? '', /heartbeat/);
  } finally {
    worker.kill();
  }
});

test('preserva a saída normal do filho', async () => {
  const worker = child('process.send({runId:43}, () => process.exit(0))');
  assert.deepEqual(await monitorSweepWorker(worker, Date.now() + 5_000, 3_000), {
    runId: 43, code: 0, failure: null,
  });
});
