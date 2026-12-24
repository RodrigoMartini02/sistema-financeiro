import assert from 'node:assert/strict';
import test from 'node:test';
import { DrizzleQueryError } from 'drizzle-orm';
import { errorLogDetails } from './errorLog';

// Auditoria /limpar: o log de erro inesperado nunca leva a consulta nem os valores do banco.

function postgresError(fields: Record<string, unknown>): Error {
  return Object.assign(new Error('duplicate key value violates unique constraint "usuarios_email_key"'), {
    severity: 'ERROR', detail: 'Key (email)=(ana@exemplo.com) already exists.', ...fields,
  });
}

test('erro do Drizzle: só o código, a restrição e a tabela do Postgres; nada da consulta, dos valores ou do detalhe', () => {
  const cause = postgresError({ code: '23505', constraint: 'usuarios_email_key', table: 'usuarios' });
  const error = new DrizzleQueryError('insert into "usuarios" ("email","cpf","senha") values ($1,$2,$3)',
    ['ana@exemplo.com', '12345678909', '$2b$12$hash'], cause);
  const details = errorLogDetails(error);
  assert.deepEqual(details, { name: 'DatabaseError', code: '23505', constraint: 'usuarios_email_key', table: 'usuarios' });
  const logged = JSON.stringify(details);
  for (const secret of ['ana@exemplo.com', '12345678909', '$2b$12$hash', 'insert into']) assert.ok(!logged.includes(secret), secret);
});

test('erro do Postgres sem o Drizzle e erro embrulhado também ficam sem a mensagem', () => {
  const direct = postgresError({ code: '23503', constraint: 'documento_pessoa_fkey' });
  assert.deepEqual(errorLogDetails(direct), { name: 'DatabaseError', code: '23503', constraint: 'documento_pessoa_fkey', table: undefined });
  const wrapped = new Error('falha ao salvar', { cause: new DrizzleQueryError('select 1 where cpf = $1', ['12345678909'], undefined) });
  assert.deepEqual(errorLogDetails(wrapped), { name: 'DatabaseError', code: undefined, constraint: undefined, table: undefined });
});

test('erro de programa ou de rede segue com nome, mensagem e pilha', () => {
  const bug = new TypeError("Cannot read properties of undefined (reading 'id')");
  const details = errorLogDetails(bug);
  assert.equal(details.name, 'TypeError');
  assert.equal(details.message, bug.message);
  assert.ok(details.stack?.includes('TypeError'));
  const network = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
  assert.equal(errorLogDetails(network).message, network.message, 'código que não é SQLSTATE não esconde a mensagem');
  assert.deepEqual(errorLogDetails('texto solto'), { name: 'string' });
});
