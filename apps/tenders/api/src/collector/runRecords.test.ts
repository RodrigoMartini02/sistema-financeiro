import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { droppedByDatabase } from './dbRetry';
import { runRecords, withCollectionRun, type CollectorContext } from './runs';

// Registro da execução (coleta_execucao) numa queda curta do banco: tenta de novo em vez de perder a etapa.

const original = { ...runRecords };
afterEach(() => Object.assign(runRecords, original));

const dropped = () => new Error('Failed query: insert into "licitacoes"."coleta_execucao"', {
  cause: new Error('Connection terminated unexpectedly'),
});

function fakeContext(warnings: unknown[]): CollectorContext {
  const client = { query: async () => ({ rows: [{ acquired: true }] }), release() {} };
  return {
    pool: { connect: async () => client },
    db: {},
    config: { coverage: 'municipal' },
    storage: null,
    now: () => new Date('2026-12-20T23:00:00Z'),
    logger: { info() {}, warn: (_: string, fields?: unknown) => void warnings.push(fields), error() {}, debug() {} },
  } as unknown as CollectorContext;
}

test('o início do registro cai uma vez e a execução segue; o fim também tenta de novo', async () => {
  const warnings: unknown[] = [];
  let starts = 0;
  let finishes = 0;
  Object.assign(runRecords, {
    delaysMs: [0, 0],
    start: async () => { starts += 1; if (starts === 1) throw dropped(); return 42; },
    finish: async () => { finishes += 1; if (finishes === 1) throw dropped(); },
  });
  let worked = 0;
  const outcome = await withCollectionRun(fakeContext(warnings), 'CONTRATOS_DIARIA', 1, async () => { worked += 1; }, () => 0);
  assert.equal(outcome.skipped, false);
  assert.equal(outcome.skipped ? null : outcome.runId, 42);
  assert.equal(worked, 1);
  assert.equal(starts, 2);
  assert.equal(finishes, 2);
  assert.equal(warnings.length, 2);
});

test('a execução que cai por queda do banco fica marcada; a que cai por outro motivo, não', async () => {
  Object.assign(runRecords, { delaysMs: [], start: async () => 7, finish: async () => {} });
  const byDatabase = await withCollectionRun(fakeContext([]), 'CONTRATOS_DIARIA', 1, async () => { throw dropped(); }, () => 0);
  assert.ok(!byDatabase.skipped && byDatabase.status === 'FALHA' && droppedByDatabase(byDatabase.details));
  const byData = await withCollectionRun(fakeContext([]), 'CONTRATOS_DIARIA', 1, async () => { throw new Error('formato novo'); }, () => 0);
  assert.ok(!byData.skipped && byData.status === 'FALHA' && !droppedByDatabase(byData.details));
});
