import assert from 'node:assert/strict';
import test from 'node:test';
import { COLLECTOR_LOCK_KEYS } from './repository';

// As travas de sessão e de transação dividem o mesmo espaço de chaves no Postgres: um número repetido faz processos sem
// relação esperarem um pelo outro (os avisos de concorrente usavam a chave do acervo de diários; auditoria /limpar).
test('travas do banco de Licitações: cada chave do registro é única', () => {
  const keys = Object.values(COLLECTOR_LOCK_KEYS);
  assert.equal(new Set(keys).size, keys.length);
  const competitorNotices: number = COLLECTOR_LOCK_KEYS.competitorNotices;
  assert.notEqual(competitorNotices, COLLECTOR_LOCK_KEYS.diaryArchives);
});
