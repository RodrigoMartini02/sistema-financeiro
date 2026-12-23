import assert from 'node:assert/strict';
import test from 'node:test';
import * as schema from '../db/schema';
import { drizzle } from 'drizzle-orm/node-postgres';
import { documentGroup, isDeclaration } from '../domains';
import { studioFilters, studioQuery } from './documentStudio';
import { TEST_DOCUMENT_TYPES, testDocumentType } from './documentTypesTestSupport';

test('a aba sai da página do tipo da conta; tipo desconhecido fica em Habilitação e orçamento não tem aba', () => {
  assert.equal(documentGroup(testDocumentType('PROPOSTA_COMERCIAL')), 'proposta');
  for (const id of ['DECLARACAO', 'CREDENCIAMENTO']) assert.equal(documentGroup(testDocumentType(id)), 'declaracoes');
  for (const id of ['CERTIDAO_FEDERAL', 'PROCURACAO', 'DOCUMENTO_IDENTIDADE'])
    assert.equal(documentGroup(testDocumentType(id)), 'habilitacao');
  assert.equal(documentGroup(undefined), 'habilitacao');
  assert.equal(documentGroup(testDocumentType('ORCAMENTO')), null);
  assert.equal(isDeclaration(testDocumentType('CREDENCIAMENTO')), true);
  assert.equal(isDeclaration(testDocumentType('PROCURACAO')), false);
  assert.equal(studioFilters.safeParse({ kind: 'template', group: 'proposta' }).success, false);
  assert.equal(studioFilters.safeParse({ kind: 'document', group: 'outra' }).success, false);
  assert.equal(studioFilters.safeParse({ kind: 'template', destination: 'orcamento' }).success, true);
  assert.equal(studioFilters.safeParse({ kind: 'document', destination: 'orcamento' }).success, false);
});

test('consulta do editor inclui a conta e classifica pela página antes de paginar, sem filtrar revisões antigas', () => {
  const db = drizzle.mock({ schema });
  for (const group of ['proposta', 'declaracoes', 'habilitacao'] as const) {
    const { sql, params } = studioQuery(db, 57, 1, undefined, { kind: 'document', group }, TEST_DOCUMENT_TYPES).toSQL();
    assert.match(sql, /where .*conta_id.*documentType.*order by .*limit .*offset/i);
    assert.equal(params[0], 57);
    assert.deepEqual(params.slice(-2), [20, 20]);
    if (group === 'habilitacao') assert.match(sql, /is null or .*not in/i);
    for (const type of TEST_DOCUMENT_TYPES) {
      const member = type.page === group;
      assert.equal(params.includes(type.id), group === 'habilitacao' ? !member : member);
    }
  }
  const history = studioQuery(db, 57, 0, 'id', { kind: 'document', group: 'declaracoes' }, TEST_DOCUMENT_TYPES).toSQL();
  assert(!history.params.includes('DECLARACAO'));
  const quotes = studioQuery(db, 57, 0, undefined, { kind: 'template', destination: 'orcamento' }, TEST_DOCUMENT_TYPES).toSQL();
  assert(quotes.params.includes('ORCAMENTO'));
  assert(!quotes.params.includes('PROPOSTA_COMERCIAL'));
});
