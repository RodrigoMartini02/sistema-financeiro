import assert from 'node:assert/strict';
import test from 'node:test';
import { usesContractInterests } from './contractFilters';
import { parseSearchSubmission, readContextSearchKeywords, uniqueSearchKeywords } from './searchKeywords';

test('a busca aplica a lista de termos e mantém frases e acentos', () => {
  assert.deepEqual(parseSearchSubmission('software, Sistemas, tributário, escolar, SOFTWARE', false), {
    kind: 'keywords', terms: ['software', 'Sistemas', 'tributário', 'escolar'],
  });
  assert.deepEqual(parseSearchSubmission(' sistema de gestão   escolar ', false), {
    kind: 'keywords', terms: ['sistema de gestão escolar'],
  });
  const terms = ['gestão, educação', 'monitor 24"', 'obra -hospitalar'];
  assert.deepEqual(parseSearchSubmission('"gestão, educação", "monitor 24""", "obra -hospitalar"', false), { kind: 'keywords', terms });
});

test('etiquetas e texto ainda digitado formam a lista sem duplicatas de caixa, acento ou espaços', () => {
  assert.deepEqual(uniqueSearchKeywords(['licitação', 'LICITACAO', 'Gestão  Pública', 'gestao publica']), ['licitação', 'Gestão Pública']);
  const chosen = parseSearchSubmission('gestão tributária,  LICITACAO', false, ['licitação']);
  assert.deepEqual(chosen, { kind: 'keywords', terms: ['licitação', 'gestão tributária'] });
  assert.deepEqual(parseSearchSubmission('software', false, ['licitação', 'gestão tributária']), {
    kind: 'keywords', terms: ['licitação', 'gestão tributária', 'software'],
  });
  const full = Array.from({ length: 30 }, (_, index) => `termo${index}`);
  assert.equal(parseSearchSubmission('TERMO0', false, full).kind, 'keywords');
  assert.equal(parseSearchSubmission('termo31', false, full).kind, 'invalid');
});

test('a limpeza exige o campo vazio e exclusões mantêm a sintaxe anterior', () => {
  assert.deepEqual(parseSearchSubmission('  ', false), { kind: 'keywords', terms: [] });
  for (const invalid of [',,', 'a', '"frase', 'x'.repeat(81), Array.from({ length: 31 }, (_, index) => `termo${index}`).join(',')]) {
    assert.equal(parseSearchSubmission(invalid, false).kind, 'invalid');
  }
  assert.deepEqual(parseSearchSubmission('software "licença de uso" -hospitalar', false), {
    kind: 'query', q: 'software "licença de uso" -hospitalar', termsMode: 'E',
  });
  assert.deepEqual(parseSearchSubmission('-hospitalar', false, ['software', 'gestão tributária']), {
    kind: 'query', q: '"software" "gestão tributária" -hospitalar', termsMode: 'OU',
  });
});

test('a busca na ficha do fornecedor é pontual e mantém a lista editável', () => {
  const query = parseSearchSubmission('sistema de gestão, escolar', true);
  assert.deepEqual(query, { kind: 'query', q: '"sistema de gestão" "escolar"', termsMode: 'OU' });
  if (query.kind !== 'query') throw new Error('Consulta contextual ausente');
  assert.deepEqual(readContextSearchKeywords(query.q, query.termsMode), ['sistema de gestão', 'escolar']);
  assert.equal(readContextSearchKeywords('"sistema de gestão" "escolar"', 'E'), undefined);
  assert.equal(usesContractInterests(new URLSearchParams(), '12345678000100'), false);
});

test('Contratos aplica a preferência na entrada e preserva links explícitos', () => {
  for (const query of ['', 'sphere=M&pagina=2', 'recorte=ramo&vigencia=vigentes&uf=SP']) {
    assert.equal(usesContractInterests(new URLSearchParams(query)), true, query);
  }
  for (const query of ['recorte=todos', 'recorte=ramo&q=software&modo=ou', 'recorte=ramo&busca=6', 'vigencia=vigentes', 'encerrados=1', 'fornecedor=12345678000100', 'orgao=12345678000100']) {
    assert.equal(usesContractInterests(new URLSearchParams(query)), false, query);
  }
});
