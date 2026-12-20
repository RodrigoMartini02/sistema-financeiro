import assert from 'node:assert/strict';
import test from 'node:test';
import { errorMessage } from './logger';

test('mensagem de erro sem causa continua igual', () => {
  assert.equal(errorMessage(new Error('falhou')), 'falhou');
  assert.equal(errorMessage('texto'), 'texto');
});

test('mostra a causa do banco e encurta a consulta do Drizzle', () => {
  const cause = Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
  const query = `Failed query: insert into "licitacoes"."coleta_tarefa" ${'($1, $2), '.repeat(200)}\nparams: ${'a,'.repeat(5000)}`;
  const message = errorMessage(new Error(query, { cause }));
  assert.match(message, /\| causa: \[ECONNRESET\] Connection terminated unexpectedly$/);
  assert.ok(!message.includes('params:'));
  assert.ok(message.length < 700);
});

test('causa sem código e causas encadeadas', () => {
  const inner = new Error('permissão negada');
  const middle = new Error('consulta falhou', { cause: inner });
  assert.equal(errorMessage(new Error('fila parou', { cause: middle })), 'fila parou | causa: consulta falhou | causa: permissão negada');
});
