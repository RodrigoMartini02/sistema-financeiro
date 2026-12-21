import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTRACT_STEPS, DAILY_JOB_STEPS, FEDERAL_STEPS, WINNERS_STEPS, dailyJobSteps } from './dailyRoutineSteps';

const WEEKDAY_STEPS = [
  'tenders-incremental',
  'tenders-deadline-reminders',
  'tenders-contracts-daily',
  'tenders-federal-cycle',
  'tenders-contract-reminders',
  'tenders-winners-daily',
  'tenders-contracts-repair',
  'tenders-municipal-refresh',
  'tenders-municipal-history',
  'tenders-notices-backfill',
  'tenders-contracts-backfill',
  'tenders-federal-backfill',
  'tenders-winners-backfill',
];
const SUNDAY_STEPS = [
  'tenders-incremental',
  'tenders-deadline-reminders',
  'tenders-contracts-daily',
  'tenders-federal-cycle',
  'tenders-contract-reminders',
  'tenders-winners-daily',
  'tenders-sweep',
  'tenders-contracts-repair',
  'tenders-municipal-refresh',
  'tenders-municipal-history',
  'tenders-notices-backfill',
  'tenders-contracts-backfill',
  'tenders-federal-backfill',
  'tenders-winners-backfill',
];

test('rotina diária: os nomes das etapas não mudam (o script do PC lê o log pelo nome) e a rotina de planos de Finanças não faz parte dela', () => {
  assert.deepEqual([...DAILY_JOB_STEPS], [
    'tenders-incremental',
    'tenders-sweep',
    'tenders-deadline-reminders',
    'tenders-contracts-daily',
    'tenders-federal-cycle',
    'tenders-contract-reminders',
    'tenders-contracts-repair',
    'tenders-winners-daily',
    'tenders-contracts-backfill',
    'tenders-notices-backfill',
    'tenders-municipal-history',
    'tenders-municipal-refresh',
    'tenders-federal-backfill',
    'tenders-winners-backfill',
  ]);
  assert.ok(!(DAILY_JOB_STEPS as readonly string[]).includes('plan-lifecycle'));
});

test('rotina diária: dia útil roda a incremental, contratos e avisos antes das cargas', () => {
  // Quarta-feira, 06:00 em Brasília (09:00 UTC, o horário do Cron Job).
  assert.deepEqual(dailyJobSteps(new Date('2026-10-07T09:00:00Z')), WEEKDAY_STEPS);
});

test('rotina diária: domingo em Brasília acrescenta a revisão dos abertos', () => {
  assert.deepEqual(dailyJobSteps(new Date('2026-10-11T09:00:00Z')), SUNDAY_STEPS);
});

test('rotina diária: as três cargas vêm depois das atualizações e avisos', () => {
  for (const instant of ['2026-10-07T09:00:00Z', '2026-10-11T09:00:00Z']) {
    const steps = dailyJobSteps(new Date(instant));
    assert.deepEqual(steps.slice(-3), ['tenders-contracts-backfill', 'tenders-federal-backfill', 'tenders-winners-backfill']);
  }
});

test('rotina diária: o ciclo federal precede os avisos de contratos e qualquer carga histórica', () => {
  for (const instant of ['2026-10-07T09:00:00Z', '2026-10-11T09:00:00Z']) {
    const steps = dailyJobSteps(new Date(instant));
    assert.ok(steps.indexOf('tenders-federal-cycle') < steps.indexOf('tenders-federal-backfill'));
    assert.ok(steps.indexOf('tenders-federal-cycle') < steps.indexOf('tenders-contracts-backfill'));
    assert.ok(steps.indexOf('tenders-federal-cycle') < steps.indexOf('tenders-contract-reminders'));
    assert.ok(steps.indexOf('tenders-contracts-daily') < steps.indexOf('tenders-federal-cycle'));
    if (steps.includes('tenders-sweep')) {
      assert.ok(steps.indexOf('tenders-federal-cycle') < steps.indexOf('tenders-sweep'));
    }
  }
});

test('rotina diária: vencedores vêm antes das cargas e da revisão dos abertos', () => {
  for (const instant of ['2026-10-07T09:00:00Z', '2026-10-11T09:00:00Z']) {
    const steps = dailyJobSteps(new Date(instant));
    const daily = steps.indexOf('tenders-winners-daily');
    assert.ok(daily > steps.indexOf('tenders-contract-reminders'));
    assert.ok(daily < steps.indexOf('tenders-contracts-backfill'));
    if (steps.includes('tenders-sweep')) {
      assert.ok(daily < steps.indexOf('tenders-sweep'));
    }
  }
});

test('rotina diária: toda etapa do dia está na lista de etapas e as dos vencedores são só as duas novas', () => {
  for (const instant of ['2026-10-07T09:00:00Z', '2026-10-11T09:00:00Z']) {
    for (const step of dailyJobSteps(new Date(instant))) {
      assert.ok((DAILY_JOB_STEPS as readonly string[]).includes(step), step);
    }
  }
  assert.deepEqual([...WINNERS_STEPS].sort(), ['tenders-winners-backfill', 'tenders-winners-daily']);
  assert.deepEqual([...FEDERAL_STEPS].sort(), ['tenders-federal-backfill', 'tenders-federal-cycle']);
});

test('rotina diária: vale o dia de Brasília, não o de UTC', () => {
  // Sábado 23:00 em Brasília já é domingo em UTC.
  assert.deepEqual(dailyJobSteps(new Date('2026-10-11T02:00:00Z')), WEEKDAY_STEPS);
  // Domingo 22:00 em Brasília já é segunda em UTC.
  assert.deepEqual(dailyJobSteps(new Date('2026-10-12T01:00:00Z')), SUNDAY_STEPS);
});

test('rotina diária em partes: editais e contratos dividem as etapas na mesma ordem, sem sobra nem repetição', () => {
  const sunday = new Date('2026-10-11T09:00:00Z');
  const notices = dailyJobSteps(sunday, false, 'editais');
  const contracts = dailyJobSteps(sunday, false, 'contratos');
  assert.deepEqual(notices, [
    'tenders-incremental',
    'tenders-deadline-reminders',
    'tenders-sweep',
    'tenders-municipal-refresh',
    'tenders-municipal-history',
    'tenders-notices-backfill',
  ]);
  assert.deepEqual(contracts, [
    'tenders-contracts-daily',
    'tenders-federal-cycle',
    'tenders-contract-reminders',
    'tenders-winners-daily',
    'tenders-contracts-repair',
    'tenders-contracts-backfill',
    'tenders-federal-backfill',
    'tenders-winners-backfill',
  ]);
  assert.deepEqual([...notices, ...contracts].sort(), [...SUNDAY_STEPS].sort());
  assert.ok([...FEDERAL_STEPS, ...WINNERS_STEPS].every((step) => CONTRACT_STEPS.has(step)), 'federais e vencedores usam a trava de contratos');
  assert.ok(!dailyJobSteps(new Date('2026-10-07T09:00:00Z'), false, 'editais').includes('tenders-sweep'));
});
