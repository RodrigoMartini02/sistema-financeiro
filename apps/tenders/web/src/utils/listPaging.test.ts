import assert from 'node:assert/strict';
import test from 'node:test';
import { readListPaging, setListPaging } from './listPaging';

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
