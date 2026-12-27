import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQueueArgs } from './queueCli';
import { JobFailureCause, type FailedCollectionJob } from './jobQueue';
import {
  autoRequeueCount, canaryDelayMs, CanaryProgress, canaryProgress, describeQueueProblem, failingSources, isCanaryDue,
  isTransientFailure, legacyPauseOrigin, pncpIsLate, QUEUE_SUPERVISION, queueHasDemand, requeueSelection,
} from './queueSupervisor';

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

test('o próximo teste da fonte pausada sai em 1 h e dobra a cada teste que falha, até 24 h', () => {
  const hours = (failures: number) => canaryDelayMs(failures, QUEUE_SUPERVISION) / (60 * 60_000);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(hours), [1, 2, 4, 8, 16, 24, 24]);
});

test('a pausa sem estado é do supervisor só se a fonte ainda cumpre a regra de falhas', () => {
  assert.equal(legacyPauseOrigin(true), 'supervisor');
  assert.equal(legacyPauseOrigin(false), 'manual');
});

test('o canário decide pela tentativa gasta, não pelo adiamento', () => {
  const at = (state: 'PENDENTE' | 'EXECUTANDO' | 'AGUARDANDO' | 'CONCLUIDA' | 'FALHOU' | 'PAUSADA', attempts: number) => ({ state, attempts });
  assert.equal(canaryProgress(null, 2), CanaryProgress.Missing);
  assert.equal(canaryProgress(at('CONCLUIDA', 3), 2), CanaryProgress.Completed);
  assert.equal(canaryProgress(at('FALHOU', 5), 4), CanaryProgress.Failed);
  assert.equal(canaryProgress(at('AGUARDANDO', 3), 2), CanaryProgress.Failed, 'falhou e espera a próxima tentativa');
  assert.equal(canaryProgress(at('AGUARDANDO', 2), 2), CanaryProgress.Waiting, 'adiado por trava ocupada');
  assert.equal(canaryProgress(at('PENDENTE', 2), 2), CanaryProgress.Waiting);
  assert.equal(canaryProgress(at('EXECUTANDO', 3), 2), CanaryProgress.Waiting);
  assert.equal(canaryProgress(at('PAUSADA', 2), 2), CanaryProgress.Missing);
});

test('o teste sai na hora marcada, só para a pausa do supervisor e sem outro canário rodando', () => {
  const now = new Date('2026-12-27T15:00:00Z');
  const due = { pauseOrigin: 'supervisor' as const, canaryJobId: null, nextCanaryAt: '2026-12-27T14:59:00Z' };
  assert.equal(isCanaryDue(due, now), true);
  assert.equal(isCanaryDue({ ...due, nextCanaryAt: '2026-12-27T15:01:00Z' }, now), false);
  assert.equal(isCanaryDue({ ...due, canaryJobId: 42 }, now), false);
  assert.equal(isCanaryDue({ ...due, pauseOrigin: 'manual' }, now), false);
  assert.equal(isCanaryDue({ ...due, nextCanaryAt: null }, now), false);
});

function failed(id: number, fields: Partial<FailedCollectionJob> = {}): FailedCollectionJob {
  return {
    id, key: `k${id}`, kind: 'FONTE_MUNICIPAL', source: 'tce-rj', slice: { municipality: String(3300100 + id), year: 2026 },
    error: 'municipal-batch tce-rj:3300100:2026: contratos: execução 1 terminou PARCIAL sem concluir a leitura', details: {},
    finishedAt: '2026-12-27T12:00:00Z', ...fields,
  };
}

test('passageira é a causa estruturada ou um dos dois textos antigos; erro de dado não é', () => {
  assert.equal(isTransientFailure(failed(1, { details: { failureCause: JobFailureCause.NativeCrash } })), true);
  assert.equal(isTransientFailure(failed(1, { details: { failureCause: JobFailureCause.BatchResultMissing } })), true);
  assert.equal(isTransientFailure(failed(1, { error: 'log: C:\\x.log | cli.ts municipal-batch --windows a saiu com código 3221226505: {}' })), true);
  assert.equal(isTransientFailure(failed(1, { error: 'O lote terminou sem resultado para esta tarefa.' })), true);
  assert.equal(isTransientFailure(failed(1)), false);
  assert.equal(isTransientFailure(failed(1, { error: 'saiu com código 1: erro', details: { failureCause: 'outra' } })), false);
  assert.equal(autoRequeueCount({}), 0);
  assert.equal(autoRequeueCount({ autoRequeues: 1 }), 1);
  assert.equal(autoRequeueCount({ autoRequeues: 'x' }), 0);
});

test('a devolução respeita o limite por tarefa, o saldo do dia, a causa e a janela já aberta', () => {
  const crash = { failureCause: JobFailureCause.NativeCrash };
  const candidates = [
    failed(1, { details: crash }),
    failed(2, { details: { ...crash, autoRequeues: 1 } }),
    failed(3),
    failed(4, { details: crash }),
    failed(5, { details: crash, kind: 'DIARIO_COLETA', slice: { state: 'AC', year: 2026 } }),
    failed(6, { details: crash }),
  ];
  const openWindows = new Set(['tce-rj|3300104|2026|']);
  const ids = (budget: number, transientOnly: boolean) =>
    requeueSelection(candidates, openWindows, budget, { maxAutoRequeues: 1, transientOnly }).map((job) => job.id);
  assert.deepEqual(ids(10, true), [1, 5, 6], 'sem a devolvida, sem o erro de dado e sem a janela aberta');
  assert.deepEqual(ids(2, true), [1, 5], 'o saldo do dia corta');
  assert.deepEqual(ids(10, false), [1, 3, 5, 6], 'no surto da retomada vale qualquer causa');
  assert.deepEqual(ids(0, true), []);
});

test('os avisos da autocorreção viram frases com a hora de Brasília', () => {
  assert.match(describeQueueProblem({ type: 'source-paused', source: 'tce-pe', failures: 184, lastError: 'HTTP 404', nextCanaryAt: '2026-12-27T13:22:00Z' }),
    /tce-pe pausada após 184 falhas; primeiro teste em 27\/12 10:22\. Último erro: HTTP 404/);
  assert.equal(describeQueueProblem({ type: 'source-resumed', source: 'tce-pe', jobs: 1110, requeued: 184 }),
    'Fonte tce-pe retomada: 1110 tarefa(s) saíram da pausa e 184 que falharam voltaram à fila.');
  assert.equal(describeQueueProblem({ type: 'source-canary-failed', source: 'tce-pe', failures: 2, nextCanaryAt: '2026-12-27T17:00:00Z' }),
    'Fonte tce-pe continua fora: 2 teste(s) seguidos falharam. Próximo teste em 27/12 14:00.');
  assert.equal(describeQueueProblem({ type: 'jobs-requeued', jobs: 19, sources: ['tce-rj'] }),
    '19 tarefa(s) que falharam por queda do comando ou lote sem resultado voltaram à fila: tce-rj.');
  assert.match(describeQueueProblem({
    type: 'source-held', source: 'tce-pe', origin: 'supervisor', pausedAt: '2026-12-27T12:22:00Z',
    nextCanaryAt: '2026-12-27T13:22:00Z', canaryRunning: false, canaryFailures: 0,
  }), /pausada pelo supervisor desde 27\/12 09:22; próximo teste em 27\/12 10:22/);
  assert.match(describeQueueProblem({
    type: 'source-held', source: 'diarios-r2', origin: 'manual', pausedAt: null, nextCanaryAt: null, canaryRunning: false, canaryFailures: 0,
  }), /pausada à mão; volta com queue resume/);
  assert.match(describeQueueProblem({ type: 'source-state-missing' }), /Migration 0042 pendente/);
});
