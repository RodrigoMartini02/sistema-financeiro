import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQueueArgs } from './queueCli';
import { describeQueueProblem, failingSources, pncpIsLate } from './queueSupervisor';

test('pausa só a fonte que falhou várias vezes sem concluir nada na janela', () => {
  assert.deepEqual(failingSources([
    { source: 'diario-sigpub', failed: 6, completed: 0, lastError: 'HTTP 429' },
    { source: 'diario-famem', failed: 9, completed: 1, lastError: 'HTTP 500' },
    { source: 'tce-pe', failed: 2, completed: 0, lastError: null },
  ], 5).map((row) => row.source), ['diario-sigpub']);
});

test('o PNCP fica atrasado sem conclusão em 36 horas ou sem nenhuma conclusão', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const lateAfter = 36 * 60 * 60_000;
  assert.equal(pncpIsLate('2026-12-19T22:00:00Z', now, lateAfter), false);
  assert.equal(pncpIsLate('2026-12-18T23:00:00Z', now, lateAfter), true);
  assert.equal(pncpIsLate(null, now, lateAfter), true);
});

test('cada problema vira uma frase para o painel e a notificação', () => {
  assert.equal(describeQueueProblem({ type: 'stalled', jobs: 2, sources: ['diario-ioes', 'tce-pe'] }),
    '2 tarefa(s) sem batimento devolvida(s) à fila: diario-ioes, tce-pe.');
  assert.match(describeQueueProblem({ type: 'source-paused', source: 'diario-sigpub', failures: 6, lastError: 'HTTP 429' }), /pausada.*HTTP 429/);
  assert.match(describeQueueProblem({ type: 'pncp-late', lastCompletedAt: null }), /ainda não concluiu/);
});

test('o comando da fila valida os argumentos', () => {
  assert.deepEqual(parseQueueArgs(['run', '--max-parallel', '6', '--exit-when-idle']),
    { command: 'run', seedCoverage: false, exitWhenIdle: true, maxParallel: 6 });
  assert.deepEqual(parseQueueArgs(['pause', '--source', 'diario-sigpub']),
    { command: 'pause', seedCoverage: false, exitWhenIdle: false, source: 'diario-sigpub' });
  assert.equal(parseQueueArgs(['retry', '--id', '42']).id, 42);
  for (const args of [[], ['explodir'], ['pause'], ['retry', '--id', '0'], ['run', '--max-parallel', '0'], ['status', 'extra']]) {
    assert.throws(() => parseQueueArgs(args), /Uso:/, args.join(' '));
  }
});
