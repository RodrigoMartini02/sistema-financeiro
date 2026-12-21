import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { COLLECTION_JOB_KINDS, COLLECTION_JOB_STATES, COVERAGE_STATUSES } from '../domains';
import { tenderCollectionJobs, tenderCoverage } from './schema';

const migration = readFileSync(join(__dirname, '..', '..', 'migrations', '0032_collection_queue.sql'), 'utf8');
/** A 0033 trocou a lista de tipos (PNCP_CONTRATOS): é a que vale para o tipo. */
const contractKindMigration = readFileSync(join(__dirname, '..', '..', 'migrations', '0033_contract_job_kind.sql'), 'utf8');

function checkedValues(column: string, sql = migration): string[] {
  const match = new RegExp(`${column} IN \\(([^)]*)\\)`).exec(sql);
  assert.ok(match, `CHECK de ${column} ausente na migration`);
  return [...match[1]!.matchAll(/'([A-Z_]+)'/g)].map((value) => value[1]!);
}

function createdColumns(table: string): string[] {
  const block = new RegExp(`CREATE TABLE licitacoes\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(migration);
  assert.ok(block, `CREATE TABLE ${table} ausente na migration`);
  return block[1]!.split('\n')
    .map((line) => /^\s{4}([a-z_]+) /.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);
}

test('os valores aceitos pelas migrations 0032 e 0033 são os mesmos das constantes de domínio', () => {
  assert.deepEqual(checkedValues('tipo', contractKindMigration), [...COLLECTION_JOB_KINDS]);
  assert.deepEqual(checkedValues('tipo'), COLLECTION_JOB_KINDS.filter((kind) => kind !== 'PNCP_CONTRATOS'));
  assert.deepEqual(checkedValues('estado'), [...COLLECTION_JOB_STATES]);
  assert.deepEqual(checkedValues('situacao'), [...COVERAGE_STATUSES]);
});

test('as colunas da migration 0032 são as mesmas do schema Drizzle', () => {
  for (const table of [tenderCollectionJobs, tenderCoverage]) {
    const config = getTableConfig(table);
    assert.equal(config.schema, 'licitacoes');
    assert.deepEqual(config.columns.map((column) => column.name).sort(), createdColumns(config.name).sort());
  }
});

test('a migration 0032 só cria tabelas novas e concede acesso apenas a papéis existentes', () => {
  assert.doesNotMatch(migration, /\b(DROP|TRUNCATE|DELETE FROM|ALTER TABLE)\b/);
  assert.match(migration, /IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_coletor'\)/);
});

test('a migration 0033 só troca a restrição do tipo, sem apagar nem mudar dados', () => {
  assert.doesNotMatch(contractKindMigration, /\b(DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM|UPDATE)\b/);
  assert.match(contractKindMigration, /DROP CONSTRAINT coleta_tarefa_tipo_check,\s+ADD CONSTRAINT coleta_tarefa_tipo_check/);
});
