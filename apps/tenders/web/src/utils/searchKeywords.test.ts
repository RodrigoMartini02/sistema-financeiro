import assert from 'node:assert/strict';
import test from 'node:test';
import { usesContractInterests } from './contractFilters';
import { formatContextSearch, formatSearchKeywords, parseSearchSubmission } from './searchKeywords';

test('a busca aplica a lista de termos e mantém frases e acentos', () => {
  assert.deepEqual(parseSearchSubmission('software, Sistemas, tributário, escolar, SOFTWARE', false), {
    kind: 'keywords', terms: ['software', 'Sistemas', 'tributário', 'escolar'],
  });
  assert.deepEqual(parseSearchSubmission(' sistema de gestão   escolar ', false), {
    kind: 'keywords', terms: ['sistema de gestão escolar'],
  });
  const terms = ['gestão, educação', 'monitor 24"', 'obra -hospitalar'];
  assert.deepEqual(parseSearchSubmission(formatSearchKeywords(terms), false), { kind: 'keywords', terms });
});

test('a limpeza exige o campo vazio e exclusões mantêm a sintaxe anterior', () => {
  assert.deepEqual(parseSearchSubmission('  ', false), { kind: 'keywords', terms: [] });
  for (const invalid of [',,', 'a', '"frase', 'x'.repeat(81), Array.from({ length: 31 }, (_, index) => `termo${index}`).join(',')]) {
    assert.equal(parseSearchSubmission(invalid, false).kind, 'invalid');
  }
  assert.deepEqual(parseSearchSubmission('software "licença de uso" -hospitalar', false), {
    kind: 'query', q: 'software "licença de uso" -hospitalar', termsMode: 'E',
  });
});

test('a busca na ficha do fornecedor é pontual e mantém a lista editável', () => {
  const query = parseSearchSubmission('sistema de gestão, escolar', true);
  assert.deepEqual(query, { kind: 'query', q: '"sistema de gestão" "escolar"', termsMode: 'OU' });
  if (query.kind !== 'query') throw new Error('Consulta contextual ausente');
  assert.equal(formatContextSearch(query.q, query.termsMode), 'sistema de gestão, escolar');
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
