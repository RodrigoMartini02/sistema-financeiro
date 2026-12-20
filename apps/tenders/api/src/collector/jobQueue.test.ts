import assert from 'node:assert/strict';
import test from 'node:test';
import { collectionJobKey, failureOutcome, retryDelayMs } from './jobQueue';

test('a chave da tarefa segue o recorte numa ordem fixa, seja qual for a ordem dos campos', () => {
  assert.equal(
    collectionJobKey('DIARIO_COLETA', 'diario-sigpub', { month: '03', state: 'PR', year: 2024 }),
    'DIARIO_COLETA:diario-sigpub:state=PR:year=2024:month=03',
  );
  assert.equal(collectionJobKey('PNCP_DIARIA', 'pncp', { day: '2026-12-19' }), 'PNCP_DIARIA:pncp:day=2026-12-19');
  assert.equal(collectionJobKey('PNCP_DIARIA', 'pncp'), 'PNCP_DIARIA:pncp');
});

test('a chave recusa fonte vazia e recorte grande demais', () => {
  assert.throws(() => collectionJobKey('PNCP_DIARIA', ' '));
  assert.throws(() => collectionJobKey('FONTE_MUNICIPAL', 'tce-rs', { municipality: 'x'.repeat(200) }));
});

test('a espera entre tentativas dobra a partir de 5 minutos e para em 6 horas', () => {
  assert.equal(retryDelayMs(1), 5 * 60_000);
  assert.equal(retryDelayMs(2), 10 * 60_000);
  assert.equal(retryDelayMs(4), 40 * 60_000);
  assert.equal(retryDelayMs(30), 6 * 60 * 60_000);
  assert.equal(retryDelayMs(0), 5 * 60_000);
});

test('a falha passageira volta à fila até esgotar as tentativas; a definitiva fecha na hora', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  assert.deepEqual(failureOutcome({ attempts: 2, maxAttempts: 5 }, true, now), {
    state: 'AGUARDANDO',
    nextAttemptAt: new Date('2026-12-20T12:10:00Z'),
  });
  assert.deepEqual(failureOutcome({ attempts: 5, maxAttempts: 5 }, true, now), { state: 'FALHOU', nextAttemptAt: null });
  assert.deepEqual(failureOutcome({ attempts: 1, maxAttempts: 5 }, false, now), { state: 'FALHOU', nextAttemptAt: null });
});
