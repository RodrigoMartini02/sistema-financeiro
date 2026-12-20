import assert from 'node:assert/strict';
import test from 'node:test';
import { isTransientDbError, outageDecision, withDbRetry } from './dbRetry';

const connectionLost = () => new Error('Failed query: select 1', { cause: new Error('Connection terminated due to connection timeout') });

test('reconhece queda de conexão na cadeia de causas e por código', () => {
  assert.equal(isTransientDbError(connectionLost()), true);
  assert.equal(isTransientDbError(Object.assign(new Error('x'), { code: 'ECONNRESET' })), true);
  assert.equal(isTransientDbError(new Error('Failed query', { cause: Object.assign(new Error('terminating'), { code: '57P01' }) })), true);
  assert.equal(isTransientDbError(new Error('Failed query', { cause: Object.assign(new Error('duplicate key'), { code: '23505' }) })), false);
  assert.equal(isTransientDbError(new Error('permission denied for table coleta_tarefa')), false);
  assert.equal(isTransientDbError('texto'), false);
});

test('tenta de novo só a queda passageira, com as esperas, e desiste no fim', async () => {
  const waits: number[] = [];
  const sleep = async (ms: number) => { waits.push(ms); };
  let calls = 0;
  assert.equal(await withDbRetry(async () => {
    calls += 1;
    if (calls < 3) throw connectionLost();
    return 'ok';
  }, { delaysMs: [10, 20, 30], sleep }), 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(waits, [10, 20]);

  calls = 0;
  await assert.rejects(withDbRetry(async () => { calls += 1; throw new Error('erro de dado'); }, { delaysMs: [10], sleep }), /erro de dado/);
  assert.equal(calls, 1);

  calls = 0;
  await assert.rejects(withDbRetry(async () => { calls += 1; throw connectionLost(); }, { delaysMs: [1, 1], sleep }), /Failed query/);
  assert.equal(calls, 3);
});

test('durante a queda continua tentando até 10 minutos e depois desiste', () => {
  const start = new Date('2026-12-20T17:30:00Z');
  assert.equal(outageDecision(start, new Date('2026-12-20T17:35:00Z')), 'retry');
  assert.equal(outageDecision(start, new Date('2026-12-20T17:40:00Z')), 'give-up');
});
