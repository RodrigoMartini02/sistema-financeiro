import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQueueArgs } from './queueCli';
import { describeQueueProblem, failingSources, pncpIsLate, queueHasDemand } from './queueSupervisor';

test('pausa só a fonte que falhou várias vezes sem concluir nada na janela', () => {
  assert.deepEqual(failingSources([
    { source: 'diario-sigpub', failed: 6, completed: 0, lastError: 'HTTP 429' },
    { source: 'diario-famem', failed: 9, completed: 1, lastError: 'HTTP 500' },
    { source: 'tce-pe', failed: 2, completed: 0, lastError: null },
  ], 5).map((row) => row.source), ['diario-sigpub']);
});

test('o PNCP fica atrasado sem conclusão em 36 horas', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const lateAfter = 36 * 60 * 60_000;
  const queuedLongAgo = '2026-12-01T00:00:00Z';
  assert.equal(pncpIsLate('2026-12-19T22:00:00Z', queuedLongAgo, now, lateAfter), false);
  assert.equal(pncpIsLate('2026-12-18T23:00:00Z', queuedLongAgo, now, lateAfter), true);
});

test('antes da primeira conclusão, o prazo conta da primeira tarefa do PNCP na fila', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const lateAfter = 36 * 60 * 60_000;
  assert.equal(pncpIsLate(null, '2026-12-20T10:00:00Z', now, lateAfter), false);
  assert.equal(pncpIsLate(null, '2026-12-18T23:00:00Z', now, lateAfter), true);
  assert.equal(pncpIsLate(null, null, now, lateAfter), false);
});

test('cada problema vira uma frase para o painel e a notificação', () => {
  assert.equal(describeQueueProblem({ type: 'stalled', jobs: 2, sources: ['diario-ioes', 'tce-pe'] }),
    '2 tarefa(s) sem batimento devolvida(s) à fila: diario-ioes, tce-pe.');
  assert.match(describeQueueProblem({ type: 'source-paused', source: 'diario-sigpub', failures: 6, lastError: 'HTTP 429' }), /pausada.*HTTP 429/);
  assert.equal(describeQueueProblem({ type: 'pncp-late', kind: 'PNCP_DIARIA', lastCompletedAt: null, firstQueuedAt: '2026-12-18T23:00:00Z' }),
    'A rotina do PNCP (editais): nenhuma conclusão pela fila desde 2026-12-18T23:00:00Z.');
  assert.equal(describeQueueProblem({ type: 'pncp-late', kind: 'PNCP_CONTRATOS', lastCompletedAt: '2026-12-19T05:26:00Z', firstQueuedAt: null }),
    'Os contratos do PNCP: nada concluído desde 2026-12-19T05:26:00Z.');
});

test('a fila tem trabalho com tarefa vencida ou com o dia ainda sem plano', () => {
  assert.equal(queueHasDemand({ dueJobs: 0, todayPlanned: true }), false);
  assert.equal(queueHasDemand({ dueJobs: 3, todayPlanned: true }), true);
  assert.equal(queueHasDemand({ dueJobs: 0, todayPlanned: false }), true);
  assert.equal(queueHasDemand({ dueJobs: 3, todayPlanned: false }), true);
});

test('o comando da fila valida os argumentos', () => {
  assert.deepEqual(parseQueueArgs(['run', '--max-parallel', '6', '--exit-when-idle']),
    { command: 'run', seedCoverage: false, exitWhenIdle: true, maxParallel: 6 });
  assert.deepEqual(parseQueueArgs(['pause', '--source', 'diario-sigpub']),
    { command: 'pause', seedCoverage: false, exitWhenIdle: false, source: 'diario-sigpub' });
  assert.equal(parseQueueArgs(['retry', '--id', '42']).id, 42);
  assert.equal(parseQueueArgs(['demand']).command, 'demand');
  for (const args of [[], ['explodir'], ['pause'], ['retry', '--id', '0'], ['run', '--max-parallel', '0'], ['status', 'extra'], ['demand', 'extra']]) {
    assert.throws(() => parseQueueArgs(args), /Uso:/, args.join(' '));
  }
});
