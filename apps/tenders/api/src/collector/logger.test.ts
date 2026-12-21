import assert from 'node:assert/strict';
import test from 'node:test';
import { errorMessage } from './logger';

test('mensagem de erro sem causa continua igual', () => {
  assert.equal(errorMessage(new Error('falhou')), 'falhou');
  assert.equal(errorMessage('texto'), 'texto');
});

test('erro sem mensagem mostra o nome e o código em vez de ficar vazio', () => {
  const timeout = Object.assign(new Error(''), { name: 'TimeoutError', code: 'ETIMEDOUT' });
  assert.equal(errorMessage(timeout), 'TimeoutError [ETIMEDOUT]');
  assert.equal(errorMessage(new Error('')), 'Error');
  assert.equal(errorMessage(new Error('', { cause: new Error('por baixo') })), 'Error | causa: por baixo');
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
