import assert from 'node:assert/strict';
import test from 'node:test';
import { collectorResourceMetrics, LOCK_WAIT_INTERVAL_MS, runRetryingDbDrop, runTendersStep, runWaitingForLock, type StepLimits } from './dailyRoutine';
import { DB_DROP_DETAIL } from './dbRetry';
import { FEDERAL_STEPS, WINNERS_STEPS } from './dailyRoutineSteps';
import { CollectorResourceBudget } from './resourceBudget';
import { COLLECTOR_LOCK_BUSY, type CollectorContext, type RunOutcome } from './runs';

// As etapas dos vencedores só rodam com TENDERS_WINNERS_ENABLED=1 (plano .plans/licitacoes-vencedores.md) e as dos
// contratos federais, com TENDERS_FEDERAL_ENABLED=1 (plano .plans/licitacoes-contratos-federais.md). Desligadas, são
// puladas antes de abrir banco, R2 ou fonte: o contexto de teste só tem o que a guarda lê.

const LIMITS: StepLimits = { deadlineAt: Date.parse('2026-10-26T20:30:00Z') };

function contextWith(enabled: boolean, log: Array<{ message: string; fields: unknown }>, federalEnabled = enabled): CollectorContext {
  return {
    config: { winners: { enabled }, federal: { enabled: federalEnabled } },
    logger: {
      info: (message: string, fields?: unknown) => void log.push({ message, fields }),
      warn: () => {},
      error: () => {},
      debug: () => {},
    },
  } as unknown as CollectorContext;
}

test('vencedores desligados: as duas etapas são puladas, com o motivo no log, sem tocar em nada', async () => {
  for (const step of WINNERS_STEPS) {
    const log: Array<{ message: string; fields: unknown }> = [];
    assert.equal(await runTendersStep(step, contextWith(false, log), LIMITS), 'skipped', step);
    assert.deepEqual(log, [{ message: 'Vencedores desligados: etapa pulada', fields: { step } }]);
  }
});

test('federais desligados: o ciclo e a carga são pulados, com o motivo no log, sem tocar em nada', async () => {
  for (const step of FEDERAL_STEPS) {
    const log: Array<{ message: string; fields: unknown }> = [];
    assert.equal(await runTendersStep(step, contextWith(true, log, false), LIMITS), 'skipped', step);
    assert.deepEqual(log, [{ message: 'Contratos federais desligados: etapa pulada', fields: { step } }]);
  }
});

test('cada chave liga só as etapas dela: vencedores desligados não pulam os federais, e vice-versa', async () => {
  // Com a chave dos federais ligada, a etapa passa da guarda e chega à execução, que sem R2 no contexto de teste sai
  // pulada pelo próprio motivo (não pela guarda): o log da guarda fica vazio.
  const federalLog: Array<{ message: string; fields: unknown }> = [];
  assert.equal(await runTendersStep('tenders-federal-cycle', contextWith(false, federalLog, true), LIMITS), 'skipped');
  assert.deepEqual(federalLog, [], 'passou da guarda dos federais');
  // Com a dos vencedores desligada, a etapa deles é pulada pela guarda, mesmo com os federais ligados.
  const winnersLog: Array<{ message: string; fields: unknown }> = [];
  assert.equal(await runTendersStep('tenders-winners-daily', contextWith(false, winnersLog, true), LIMITS), 'skipped');
  assert.equal(winnersLog.length, 1);
  assert.equal(winnersLog[0]?.message, 'Vencedores desligados: etapa pulada');
});

test('métricas da rotina: falha de medição não impede etapa independente nem oculta a pendência', async () => {
  const context = contextWith(false, []);
  context.resourceBudget = new CollectorResourceBudget({
    directory: 'nao-usado',
    sampleDisk: async () => { throw new Error('pasta temporária indisponível'); },
  });
  const result = await collectorResourceMetrics(context, 'etapa:fim');
  assert.equal(result.resources?.measurementFailures, 1);
  assert.equal(result.resources?.last, null);
  assert.equal(result.storage, null);
});

// Trava ocupada (a publicação de diários segura a trava dos contratos ou a das coletas por um lote curto):
// a etapa espera e tenta de novo, em vez de ser pulada e derrubar a coleta do PNCP.
function lockClock(startMs = Date.parse('2026-12-20T22:00:00Z')) {
  let nowMs = startMs;
  const warnings: unknown[] = [];
  const pauses: number[] = [];
  return {
    context: { now: () => new Date(nowMs), logger: { warn: (_: string, fields?: unknown) => void warnings.push(fields), info() {}, error() {}, debug() {} } } as unknown as Pick<CollectorContext, 'logger' | 'now'>,
    pause: async (ms: number) => { pauses.push(ms); nowMs += ms; },
    warnings,
    pauses,
    startMs,
  };
}
const busy: RunOutcome = { skipped: true, reason: COLLECTOR_LOCK_BUSY };
const done = { skipped: false, runId: 7, status: 'SUCESSO' } as unknown as RunOutcome;

test('trava ocupada: a etapa tenta de novo a cada minuto e conclui quando a trava libera', async () => {
  const clock = lockClock();
  const answers = [busy, busy, done];
  let calls = 0;
  const outcome = await runWaitingForLock(async () => answers[calls++]!, clock.context, 'tenders-contracts-daily', clock.startMs + 12 * 60 * 60_000, clock.pause);
  assert.equal(outcome, done);
  assert.equal(calls, 3);
  assert.deepEqual(clock.pauses, [LOCK_WAIT_INTERVAL_MS, LOCK_WAIT_INTERVAL_MS]);
  assert.deepEqual(clock.warnings, [{ step: 'tenders-contracts-daily' }, { step: 'tenders-contracts-daily' }]);
});

test('trava sempre ocupada: desiste depois de 30 minutos e devolve a etapa pulada', async () => {
  const clock = lockClock();
  let calls = 0;
  const outcome = await runWaitingForLock(async () => { calls += 1; return busy; }, clock.context, 'tenders-contracts-daily', clock.startMs + 12 * 60 * 60_000, clock.pause);
  assert.equal(outcome, busy);
  assert.equal(clock.pauses.length, 30);
  assert.equal(calls, 31);
});

test('o prazo da rotina corta a espera pela trava', async () => {
  const clock = lockClock();
  let calls = 0;
  await runWaitingForLock(async () => { calls += 1; return busy; }, clock.context, 'tenders-incremental', clock.startMs + 5 * 60_000 + 1, clock.pause);
  assert.equal(clock.pauses.length, 5);
  assert.equal(calls, 6);
});

test('etapa pulada por outro motivo não espera a trava', async () => {
  const clock = lockClock();
  const other: RunOutcome = { skipped: true, reason: 'sem dia pendente' };
  let calls = 0;
  assert.equal(await runWaitingForLock(async () => { calls += 1; return other; }, clock.context, 'tenders-contracts-backfill', clock.startMs + 60 * 60_000, clock.pause), other);
  assert.equal(calls, 1);
  assert.deepEqual(clock.pauses, []);
});

// Queda de conexão do banco no meio da etapa: a etapa roda de novo (2 min, 5 min) em vez de derrubar a tarefa do PNCP.
const droppedRun = { skipped: false, runId: 8, status: 'FALHA', details: { [DB_DROP_DETAIL]: true } } as unknown as RunOutcome;
const brokenRun = { skipped: false, runId: 9, status: 'FALHA', details: {} } as unknown as RunOutcome;
const droppedError = () => new Error('Failed query: insert into "licitacoes"."coleta_execucao"', { cause: new Error('Connection terminated unexpectedly') });

test('banco caiu uma vez: a etapa roda de novo depois de 2 minutos e conclui', async () => {
  const clock = lockClock();
  const answers = [droppedRun, done];
  let calls = 0;
  const outcome = await runRetryingDbDrop(async () => answers[calls++]!, clock.context, 'tenders-contracts-daily', clock.startMs + 12 * 60 * 60_000, clock.pause);
  assert.equal(outcome, done);
  assert.deepEqual(clock.pauses, [2 * 60_000]);
  assert.deepEqual(clock.warnings, [{ step: 'tenders-contracts-daily', attempt: 1 }]);
});

test('banco caiu três vezes: a etapa desiste depois de 2 e 5 minutos e devolve a falha', async () => {
  const clock = lockClock();
  let calls = 0;
  const outcome = await runRetryingDbDrop(async () => { calls += 1; return droppedRun; }, clock.context, 'tenders-contracts-daily', clock.startMs + 12 * 60 * 60_000, clock.pause);
  assert.equal(outcome, droppedRun);
  assert.equal(calls, 3);
  assert.deepEqual(clock.pauses, [2 * 60_000, 5 * 60_000]);
});

test('erro de banco que escapa da etapa também faz a etapa rodar de novo; outro erro sobe na hora', async () => {
  const clock = lockClock();
  let calls = 0;
  const outcome = await runRetryingDbDrop(async () => { calls += 1; if (calls === 1) throw droppedError(); return done; }, clock.context, 'tenders-contracts-repair', clock.startMs + 12 * 60 * 60_000, clock.pause);
  assert.equal(outcome, done);
  assert.equal(calls, 2);
  const other = lockClock();
  await assert.rejects(runRetryingDbDrop(async () => { throw new Error('formato novo'); }, other.context, 'tenders-contracts-repair', other.startMs + 60 * 60_000, other.pause), /formato novo/);
  assert.deepEqual(other.pauses, []);
});

test('falha por outro motivo não repete, e o prazo da rotina corta as novas tentativas', async () => {
  const clock = lockClock();
  let calls = 0;
  assert.equal(await runRetryingDbDrop(async () => { calls += 1; return brokenRun; }, clock.context, 'tenders-contracts-daily', clock.startMs + 60 * 60_000, clock.pause), brokenRun);
  assert.equal(calls, 1);
  const late = lockClock();
  let lateCalls = 0;
  await runRetryingDbDrop(async () => { lateCalls += 1; return droppedRun; }, late.context, 'tenders-contracts-daily', late.startMs + 3 * 60_000, late.pause);
  assert.equal(lateCalls, 2);
  assert.deepEqual(late.pauses, [2 * 60_000]);
});
