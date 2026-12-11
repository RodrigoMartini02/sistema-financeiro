import assert from 'node:assert/strict';
import test from 'node:test';
import { listSearchContext, readListPaging, reuseCompleteFirstPage, setListPaging } from './listPaging';

test('listas: a URL aceita 10, 30 e 50 resultados e começa com 30 na primeira página', () => {
  assert.deepEqual(readListPaging(new URLSearchParams()), { page: 1, perPage: 30 });
  assert.deepEqual(readListPaging(new URLSearchParams('pagina=0&porPagina=100')), { page: 1, perPage: 30 });
  for (const perPage of [10, 30, 50]) {
    const params = new URLSearchParams('q=limpeza&sphere=M');
    setListPaging(params, { page: 2, perPage });
    assert.deepEqual(readListPaging(params), { page: 2, perPage });
    setListPaging(params, { page: 1, perPage });
    assert.equal(params.has('pagina'), false);
    assert.equal(params.get('q'), 'limpeza');
    assert.equal(params.get('sphere'), 'M');
  }
});

test('ampliar de 30 para 50 reaproveita todos os 29 resultados de uma primeira página completa', () => {
  const data = { page: 1, perPage: 30, items: Array.from({ length: 29 }, (_, index) => index), total: 29, hasNext: false };
  assert.deepEqual(reuseCompleteFirstPage(data, { page: 1, perPage: 50 }), { ...data, perPage: 50 });
  assert.equal(reuseCompleteFirstPage({ ...data, hasNext: true }, { page: 1, perPage: 50 }), undefined);
  assert.equal(reuseCompleteFirstPage({ ...data, page: 2 }, { page: 1, perPage: 50 }), undefined);
  assert.equal(reuseCompleteFirstPage({ ...data, total: undefined, hasNext: undefined }, { page: 1, perPage: 50 }), undefined);
  assert.equal(reuseCompleteFirstPage(data, { page: 1, perPage: 10 }), undefined);
});

test('só página e limite ficam fora da identidade da busca', () => {
  const context = listSearchContext('supplierCnpj=1&sphere=M&q=limpeza&sort=publishedDesc&page=1&perPage=30');
  assert.equal(context, listSearchContext('page=2&supplierCnpj=1&q=limpeza&sphere=M&perPage=50&sort=publishedDesc'));
  assert.notEqual(context, listSearchContext('supplierCnpj=2&sphere=M&q=limpeza&sort=publishedDesc'));
  assert.notEqual(context, listSearchContext('supplierCnpj=1&sphere=E&q=limpeza&sort=publishedDesc'));
  assert.notEqual(context, listSearchContext('supplierCnpj=1&sphere=M&q=limpeza&sort=closingAsc'));
});
