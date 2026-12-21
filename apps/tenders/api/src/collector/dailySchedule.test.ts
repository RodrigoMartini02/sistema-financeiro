import assert from 'node:assert/strict';
import test from 'node:test';
import { DAILY_JOBS_USAGE, latestDailySlot, parseDailyJobsArgs } from './dailySchedule';
import { dailyJobSteps } from './dailyRoutineSteps';

test('a rodada de domingo continua devida na segunda antes do próximo horário', () => {
  const slot = latestDailySlot(new Date('2026-12-07T11:00:00Z'), '19:00');
  assert.equal(slot, '2026-12-06T19:00:00-03:00');
  assert.ok(dailyJobSteps(new Date(slot)).includes('tenders-sweep'));
});

test('a rodada vence no horário configurado em Brasília, inclusive na virada do mês', () => {
  assert.equal(latestDailySlot(new Date('2027-01-01T12:29:59Z'), '09:30'), '2026-12-31T09:30:00-03:00');
  assert.equal(latestDailySlot(new Date('2027-01-01T12:30:00Z'), '09:30'), '2027-01-01T09:30:00-03:00');
  assert.throws(() => latestDailySlot(new Date(), '25:00'), /Horário/);
});

test('daily-jobs aceita nenhum argumento, o horário agendado ou uma parte da rotina', () => {
  assert.deepEqual(parseDailyJobsArgs([]), {});
  assert.deepEqual(parseDailyJobsArgs(['--scheduled-at', '19:00']), { scheduleTime: '19:00' });
  assert.deepEqual(parseDailyJobsArgs(['--parte', 'editais']), { part: 'editais' });
  assert.deepEqual(parseDailyJobsArgs(['--parte', 'contratos']), { part: 'contratos' });
  for (const args of [['--parte'], ['--parte', 'tudo'], ['--scheduled-at', '25:00'], ['--parte', 'editais', '--scheduled-at', '19:00'], ['--outra', 'x']]) {
    assert.throws(() => parseDailyJobsArgs(args), (error: unknown) => error instanceof Error && error.message === DAILY_JOBS_USAGE, args.join(' '));
  }
});
