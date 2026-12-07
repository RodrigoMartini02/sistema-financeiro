import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { closeLocalTestDatabase, databaseTestsSkipReason, withRollback } from './dbTestSupport';
import { prepareDailySlot, readDailyDelay, readDailySlot, saveDailyProgress } from './dailySchedule';

describe('retomada de rotina agendada', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('reutiliza o mesmo horário após a trava e mantém as etapas concluídas ao retomar', async () => {
    await withRollback(async (tx) => {
      const now = new Date('2030-12-01T22:10:00Z');
      const slot = await prepareDailySlot(tx, now, '19:00');
      assert.ok(slot);
      assert.equal(slot.status, 'PARCIAL');
      assert.deepEqual(await readDailyDelay(tx, now), { scheduledAt: slot.scheduledAt });
      assert.equal((await prepareDailySlot(tx, now, '19:00'))?.id, slot.id);
      await saveDailyProgress(tx, slot.id, 'EXECUTANDO', ['tenders-incremental'], true);
      assert.deepEqual((await readDailySlot(tx, slot.id))?.completedSteps, ['tenders-incremental']);
      await saveDailyProgress(tx, slot.id, 'SUCESSO', ['tenders-incremental']);
      assert.equal(await prepareDailySlot(tx, now, '19:00'), null);
      assert.equal(await readDailyDelay(tx, now), null);
    });
  });

  test('uma etapa pendente não bloqueia a próxima diária e conserva a varredura de domingo', async () => {
    await withRollback(async (tx) => {
      const sunday = new Date('2030-12-01T22:10:00Z');
      const monday = new Date('2030-12-02T22:10:00Z');
      const previous = await prepareDailySlot(tx, sunday, '19:00');
      assert.ok(previous);
      const latest = await prepareDailySlot(tx, monday, '19:00');
      assert.ok(latest);
      assert.notEqual(latest.id, previous.id);
      assert.equal(latest.recoverSweep, true);
      assert.equal(latest.scheduledAt, '2030-12-02T19:00:00-03:00');
      assert.equal((await readDailySlot(tx, previous.id))?.status, 'PARCIAL');
    });
  });
});
