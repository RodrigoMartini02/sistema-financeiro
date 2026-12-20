import assert from 'node:assert/strict';
import test from 'node:test';
import { diaryExitCode, diaryRunOptions } from './diaryArchiveCli';
import { nextDiaryPass, reviewDelayMs } from './diaryArchiveRuns';
import { DIARY_BACKLOG_SOURCE, jobCommands } from './jobCommands';
import { DIARY_STATES, plannedCollectionJobs } from './jobPlanner';
import { COLLECTION_JOB_PRIORITY, collectionJobKey } from './jobQueue';
import { PermanentJobError, REPLAN_RETRY_MS, replanDue } from './jobRunner';
import { pastSourceDay, scheduledSourceDay } from './municipalSources';

const DAY = 86_400_000;

test('a revisão de uma edição incompleta espaça: 1, 2, 4... dias, até 30', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((reviews) => reviewDelayMs(reviews) / DAY), [1, 2, 4, 8, 16, 30, 30]);
});

test('a próxima passada depende do que ficou pendente', () => {
  const base = { complete: false, cycleEnded: true, failures: [] as string[], reviews: 2, linkedNow: false };
  assert.deepEqual(nextDiaryPass({ ...base, complete: true }), { delayMs: 0, reviews: 0 });
  assert.deepEqual(nextDiaryPass({ ...base, cycleEnded: false }), { delayMs: 0, reviews: 2 });
  assert.deepEqual(nextDiaryPass({ ...base, failures: ['Tentativa pendente: queda do banco'] }), { delayMs: 5 * 60_000, reviews: 2 });
  assert.deepEqual(nextDiaryPass({ ...base, failures: ['Aguardando trava: outra coleta em execução.'] }), { delayMs: 30 * 60_000, reviews: 2 });
  assert.deepEqual(nextDiaryPass({ ...base, failures: ['Contrato sem correspondência única.'] }), { delayMs: 4 * DAY, reviews: 3 });
  // Um vínculo novo na passada recomeça o espaçamento.
  assert.deepEqual(nextDiaryPass({ ...base, linkedNow: true }), { delayMs: DAY, reviews: 1 });
});

test('o código de saída só adia quando nada avançou, e o acervo volta enquanto restar trabalho', () => {
  assert.equal(diaryExitCode({ failed: 0, waitingLock: true, linked: 3 }), 0);
  assert.equal(diaryExitCode({ failed: 0, waitingLock: true, completed: 1 }), 0);
  assert.equal(diaryExitCode({ failed: 0, waitingLock: true }), 75);
  assert.equal(diaryExitCode({ failed: 0, waitingResources: true, linked: 0 }), 75);
  const drain = { drain: true, maxFiles: 60 };
  assert.equal(diaryExitCode({ started: 60, failed: 2, linked: 10 }, drain), 75);
  assert.equal(diaryExitCode({ started: 12, failed: 0, waitingResources: true }, drain), 75);
  assert.equal(diaryExitCode({ started: 60, failed: 60 }, drain), 1);
  assert.equal(diaryExitCode({ started: 20, failed: 0, linked: 4 }, drain), 0);
  assert.equal(diaryExitCode({ started: 0, failed: 0 }, drain), 0);
});

test('o modo acervo exige --apply, não combina com --follow e aceita lotes até 100', () => {
  assert.equal(diaryRunOptions(['--apply', '--drain', '--max-files', '60']).drain, true);
  assert.equal(diaryRunOptions(['--apply', '--max-files', '100']).maxFiles, 100);
  assert.throws(() => diaryRunOptions(['--drain']));
  assert.throws(() => diaryRunOptions(['--apply', '--follow', '--drain']));
  assert.throws(() => diaryRunOptions(['--apply', '--max-files', '101']));
});

test('o acervo de cada UF entra uma vez por mês, abaixo da publicação diária, e roda em modo acervo', () => {
  const jobs = plannedCollectionJobs(new Date('2026-12-20T15:00:00Z')).filter((job) => job.source === DIARY_BACKLOG_SOURCE);
  assert.deepEqual(jobs.map((job) => job.slice?.state), DIARY_STATES);
  assert.ok(jobs.every((job) => job.kind === 'DIARIO_PUBLICACAO' && job.priority === COLLECTION_JOB_PRIORITY.diaryBacklog));
  assert.equal(collectionJobKey('DIARIO_PUBLICACAO', DIARY_BACKLOG_SOURCE, jobs[0]!.slice), `DIARIO_PUBLICACAO:${DIARY_BACKLOG_SOURCE}:state=AC:month=2026-12`);
  assert.ok(COLLECTION_JOB_PRIORITY.recentDiaries < COLLECTION_JOB_PRIORITY.diaryBacklog
    && COLLECTION_JOB_PRIORITY.diaryBacklog < COLLECTION_JOB_PRIORITY.municipalSources);
  assert.deepEqual(jobCommands({ kind: 'DIARIO_PUBLICACAO', source: DIARY_BACKLOG_SOURCE, slice: { state: 'MT', month: '2026-12' } }),
    [{ script: 'diaryArchiveCli.ts', args: ['--apply', '--drain', '--max-files', '60', '--state', 'MT'] }]);
  assert.throws(() => jobCommands({ kind: 'DIARIO_PUBLICACAO', source: DIARY_BACKLOG_SOURCE, slice: { month: '2026-12' } }), PermanentJobError);
});

test('a rodada replaneja quando a data de Brasília muda, com nova tentativa espaçada se o plano falhar', () => {
  const now = Date.parse('2026-12-21T03:05:00Z');
  assert.equal(replanDue('2026-12-20', '2026-12-20', null, now), false);
  assert.equal(replanDue('2026-12-20', '2026-12-21', null, now), true);
  assert.equal(replanDue('2026-12-20', '2026-12-21', now - 60_000, now), false);
  assert.equal(replanDue('2026-12-20', '2026-12-21', now - REPLAN_RETRY_MS, now), true);
});

test('datas impossíveis das fontes municipais ficam vazias', () => {
  const now = new Date('2026-12-20T15:00:00Z');
  assert.equal(pastSourceDay('2025-03-14', now), '2025-03-14');
  assert.equal(pastSourceDay('2026-12-27', now), '2026-12-27');
  for (const typo of ['3023-02-06', '2260-03-16', '0002-02-20', '2029-07-30', '1980-12-27', '2026-12-28', '2025-02-30']) {
    assert.equal(pastSourceDay(typo, now), null, typo);
  }
  assert.equal(scheduledSourceDay('2027-06-01', now), '2027-06-01');
  assert.equal(scheduledSourceDay('2202-11-20', now), null);
  assert.equal(scheduledSourceDay('2028-01-01', now), null);
});
