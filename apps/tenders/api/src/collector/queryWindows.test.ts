import assert from 'node:assert/strict';
import test from 'node:test';
import { nextDailyQueryWindow, pendingQueryWindows, recordedQueryWindows, splitQueryWindow } from './queryWindows';

test('retoma a primeira lacuna mesmo se dias posteriores estiverem confirmados', () => {
  const key = 'pncp/publicacao/6/*';
  const history = recordedQueryWindows({ queries: [
    { key, from: '2026-11-04', to: '2026-11-05', completed: true },
    { key, from: '2026-11-06', to: '2026-11-12', completed: false },
    { key, from: '2026-11-13', to: '2026-11-16', completed: true },
  ] });
  assert.deepEqual(nextDailyQueryWindow('2026-11-19', history, 7), { from: '2026-11-06', to: '2026-11-12' });
  history.push({ key, from: '2026-11-06', to: '2026-11-12', completed: true });
  assert.deepEqual(nextDailyQueryWindow('2026-11-19', history, 7), { from: '2026-11-17', to: '2026-11-19' });
});

test('a execução diária revisita ontem mesmo com a última coleta concluída hoje', () => {
  assert.deepEqual(nextDailyQueryWindow('2026-12-04', [
    { key: 'consulta', from: '2026-12-01', to: '2026-12-04', completed: true },
  ], 7), { from: '2026-12-03', to: '2026-12-04' });
});

test('reparo separa lacunas por dias confirmados e divide janelas sem sobreposição', () => {
  const range = { from: '2026-11-30', to: '2026-12-06' };
  assert.deepEqual(pendingQueryWindows(range, [
    { from: '2026-12-02', to: '2026-12-03' },
    { from: '2026-11-26', to: '2026-11-30' },
    { from: '2026-12-03', to: '2026-12-04' },
  ]), [
    { from: '2026-12-01', to: '2026-12-01' },
    { from: '2026-12-05', to: '2026-12-06' },
  ]);
  assert.deepEqual(splitQueryWindow(range), [
    { from: '2026-11-30', to: '2026-12-03' },
    { from: '2026-12-04', to: '2026-12-06' },
  ]);
  assert.equal(splitQueryWindow({ from: range.from, to: range.from }), null);
  assert.deepEqual(recordedQueryWindows({ queries: [{ key: 'test', from: '2026-11-31', to: range.to, completed: true }] }), []);
});
