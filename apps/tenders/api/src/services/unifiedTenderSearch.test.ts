import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeTenderSearchPages, unifiedTenderSearch } from './unifiedTenderSearch';

interface Item { id: number | null; pncpControlNumber: string | null; publishedAt: string; value: number }
const item = (id: number, control: string | null, date: string, value = 10): Item =>
  ({ id, pncpControlNumber: control, publishedAt: date, value });
const options = { page: 1, perPage: 2, sort: 'publishedDesc' as const, value: (row: Item) => row.value, until: () => null };
const local = { items: [item(2, null, '2026-12-16'), item(3, '2', '2026-12-14'), item(4, null, '2026-12-12')], page: 1, perPage: 5, total: 3 };
const remote = { items: [item(1, '1', '2026-12-17'), item(3, '2', '2026-12-14')], page: 1, perPage: 5 };

test('EDIÇÃO local e PNCP ocupam a mesma paginação sem duplicar o controle oficial', () => {
  const first = mergeTenderSearchPages(local, remote, options);
  const second = mergeTenderSearchPages(local, remote, { ...options, page: 2 });
  assert.deepEqual([...first.items, ...second.items].map((row) => row.id), [1, 2, 3, 4]);
  assert.equal(first.hasNext, true);
  assert.equal(second.hasNext, false);
  assert.equal(first.total, 4);
});

test('preserva paginação mesmo quando a fonte local contém mais páginas e há duplicatas', async () => {
  let requested = 0;
  const response = await unifiedTenderSearch({ ...options, page: 2 }, async () => remote, async (page, perPage) => {
    assert.equal(page, 1);
    requested = perPage;
    return { ...local, hasNext: true };
  });
  assert.ok(requested >= 6);
  assert.equal(response.total, undefined);
  assert.equal(response.hasNext, true);
  assert.deepEqual(response.items.map((row) => row.id), [3, 4]);
});

test('retorna os dados já incorporados quando a consulta oficial falha', async () => {
  const result = await unifiedTenderSearch(options, async () => { throw Error('Portal indisponível'); }, async () => local);
  assert.deepEqual(result.items.map((row) => row.id), [2, 3]);
  assert.equal(result.partial, true);
});
