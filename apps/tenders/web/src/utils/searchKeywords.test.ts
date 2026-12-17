import assert from 'node:assert/strict';
import test from 'node:test';
import { parseContractSearchParams, toContractApiQuery, toContractSearchParams, withContractFilters } from './contractFilters';
import { parseSearchParams, toApiQuery, toSearchParams, withFilters } from './searchFilters';
import { parseSearchSubmission, readQuotedKeywords, searchNumberInput, uniqueSearchKeywords } from './searchKeywords';

test('a barra distingue identificadores de objetos em Editais e Contratos', () => {
  for (const reference of ['1', '0001', '90030/2024', 'Processo administrativo 181/2025', 'Pregão Presencial 237/2025',
    '154.00015971/2026-66', 'AF018413/2025', 'Contrato Nº 254/2025', '82892373000189-1-000015/2024']) {
    assert.equal(searchNumberInput(reference), reference);
  }
  assert.equal(searchNumberInput('Controle PNCP: 82892373000189-1-000015/2024'), '82892373000189-1-000015/2024');
  assert.equal(searchNumberInput('Nº 254'), '254');
  assert.equal(searchNumberInput('Número: Referência especial 18 B'), 'Referência especial 18 B');
  for (const object of ['sistemas 2025', 'software, edital 237/2025', '-2025', 'pregão para comprar 14 impressoras']) {
    assert.equal(searchNumberInput(object), null);
  }
});

test('a busca aplica a lista de termos e mantém frases e acentos', () => {
  assert.deepEqual(parseSearchSubmission('software, Sistemas, tributário, escolar, SOFTWARE'), {
    kind: 'keywords', terms: ['software', 'Sistemas', 'tributário', 'escolar'],
  });
  assert.deepEqual(parseSearchSubmission(' sistema de gestão   escolar '), {
    kind: 'keywords', terms: ['sistema de gestão escolar'],
  });
  const terms = ['gestão, educação', 'monitor 24"', 'obra -hospitalar'];
  assert.deepEqual(parseSearchSubmission('"gestão, educação", "monitor 24""", "obra -hospitalar"'), { kind: 'keywords', terms });
});

test('etiquetas e texto ainda digitado formam a lista sem duplicatas de caixa, acento ou espaços', () => {
  assert.deepEqual(uniqueSearchKeywords(['licitação', 'LICITACAO', 'Gestão  Pública', 'gestao publica']), ['licitação', 'Gestão Pública']);
  const chosen = parseSearchSubmission('gestão tributária,  LICITACAO', ['licitação']);
  assert.deepEqual(chosen, { kind: 'keywords', terms: ['licitação', 'gestão tributária'] });
  assert.deepEqual(parseSearchSubmission('software', ['licitação', 'gestão tributária']), {
    kind: 'keywords', terms: ['licitação', 'gestão tributária', 'software'],
  });
  const full = Array.from({ length: 30 }, (_, index) => `termo${index}`);
  assert.equal(parseSearchSubmission('TERMO0', full).kind, 'keywords');
  assert.equal(parseSearchSubmission('termo31', full).kind, 'invalid');
});

test('a limpeza exige o campo vazio e exclusões mantêm a sintaxe anterior', () => {
  assert.deepEqual(parseSearchSubmission('  '), { kind: 'keywords', terms: [] });
  for (const invalid of [',,', 'a', '"frase', 'x'.repeat(81), Array.from({ length: 31 }, (_, index) => `termo${index}`).join(',')]) {
    assert.equal(parseSearchSubmission(invalid).kind, 'invalid');
  }
  assert.deepEqual(parseSearchSubmission('software "licença de uso" -hospitalar'), {
    kind: 'query', q: 'software "licença de uso" -hospitalar', terms: [], termsMode: 'E',
  });
  assert.deepEqual(parseSearchSubmission('-hospitalar', ['software', 'gestão tributária']), {
    kind: 'query', q: '-hospitalar', terms: ['software', 'gestão tributária'], termsMode: 'OU',
  });
});

test('links anteriores da ficha do fornecedor continuam exibindo as palavras em etiquetas', () => {
  assert.deepEqual(readQuotedKeywords('"sistema de gestão" "escolar"', 'OU'), ['sistema de gestão', 'escolar']);
  assert.equal(readQuotedKeywords('"sistema de gestão" "escolar"', 'E'), undefined);
});

test('etiquetas explícitas sobrevivem à URL, e limpar o texto mantém UF e volta à ordem geral', () => {
  const url = new URLSearchParams('recorte=ramo&uf=SP&modo=ou&ordem=relevancia');
  const terms = ['Gestão pública', 'Monitor 24"'];
  terms.forEach((term) => url.append('termo', term));

  const notice = parseSearchParams(url);
  const contract = parseContractSearchParams(url);
  assert.deepEqual(parseSearchParams(toSearchParams(notice)), notice);
  assert.deepEqual(parseContractSearchParams(toContractSearchParams(contract)), contract);
  for (const query of [toApiQuery(notice), toContractApiQuery(contract)]) {
    const params = new URLSearchParams(query);
    assert.deepEqual(params.getAll('term'), terms);
    assert.equal(params.get('termsMode'), 'OU');
    assert.equal(params.get('sort'), 'relevance');
  }
  const empty = { q: '', terms: [], termsMode: 'E' as const };
  for (const cleared of [withFilters(notice, empty), withContractFilters(contract, empty)]) {
    assert.deepEqual(cleared.terms, []);
    assert.deepEqual(cleared.states, ['SP']);
    assert.equal(cleared.sort, 'publishedDesc');
  }
});
