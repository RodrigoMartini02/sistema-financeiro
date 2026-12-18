import assert from 'node:assert/strict';
import test from 'node:test';
import * as schema from '../db/schema';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DOCUMENT_TYPES, documentGroup } from '../domains';
import { listStudio, studioFilters } from './documentStudio';

test('classifica sem inventar tipos, pessoas ou vínculos de edital', () => {
  for (const id of ['PROPOSTA_COMERCIAL', 'FICHA_CADASTRAL_FORNECEDOR']) assert.equal(documentGroup(id), 'proposta');
  for (const id of ['DECLARACAO', 'DECLARACAO_HABILITACAO']) assert.equal(documentGroup(id), 'declaracoes');
  for (const id of [null, undefined, 'DESCONHECIDO', 'CERTIDAO_FEDERAL', 'PROCURACAO', 'DOCUMENTO_IDENTIDADE'])
    assert.equal(documentGroup(id), 'habilitacao');
  assert.equal(studioFilters.safeParse({ kind: 'template', group: 'proposta' }).success, false);
  assert.equal(studioFilters.safeParse({ kind: 'document', group: 'outra' }).success, false);
  assert.equal(studioFilters.safeParse({ kind: 'document', group: 'declaracoes', type: 'DECLARACAO_CUSTOS_TRABALHISTAS' }).success, true);
});

test('consulta do editor inclui a conta e classifica antes de paginar, sem filtrar revisões antigas', () => {
  const db = drizzle.mock({ schema });
  for (const group of ['proposta', 'declaracoes', 'habilitacao'] as const) {
    const { sql, params } = listStudio(db, 57, 1, undefined, { kind: 'document', group }).toSQL();
    assert.match(sql, /where .*conta_id.*documentType.*order by .*limit .*offset/i);
    assert.equal(params[0], 57);
    assert.deepEqual(params.slice(-2), [20, 20]);
    if (group === 'habilitacao') assert.match(sql, /is null or .*not in/i);
    for (const type of DOCUMENT_TYPES) {
      const member = documentGroup(type.id) === group;
      assert.equal(params.includes(type.id), group === 'habilitacao' ? !member : member);
    }
  }
  const history = listStudio(db, 57, 0, 'id', { kind: 'document', group: 'declaracoes' }).toSQL();
  assert(!history.params.includes('DECLARACAO'));
  assert(!listStudio(db, 57, 0, undefined, { kind: 'template' }).toSQL().params.includes('PROPOSTA_COMERCIAL'));
});
