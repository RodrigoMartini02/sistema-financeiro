import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ContractStoreAccess, ContractStoreStatus } from './reader';
import { createStoreRevisionCache } from './revisionCache';

test('cache reaproveita a mesma consulta e separa filtros, publicações e armazéns', async () => {
  let revision = 'a';
  const store = (): ContractStoreAccess => ({
    status: (): ContractStoreStatus => ({ ready: true, revision, publishedAt: null, today: null, totals: null }),
    query: () => { throw new Error('Não usado neste teste'); },
  });
  const read = createStoreRevisionCache<number>();
  const local = store();
  let loads = 0;
  const load = async () => ++loads;

  const first = read(local, 'M', load);
  assert.equal(first, read(local, 'M', load));
  assert.equal(await first, 1);
  assert.equal(await read(local, 'F', load), 2);
  assert.equal(await read(store(), 'M', load), 3);
  revision = 'b';
  assert.equal(await read(local, 'M', load), 4);
});

test('cache permite nova tentativa depois de uma consulta que falhou', async () => {
  const store: ContractStoreAccess = {
    status: () => ({ ready: true, revision: 'a', publishedAt: null, today: null, totals: null }),
    query: () => { throw new Error('Não usado neste teste'); },
  };
  const read = createStoreRevisionCache<number>();
  await assert.rejects(read(store, 'key', async () => { throw new Error('consulta interrompida'); }), /interrompida/);
  assert.equal(await read(store, 'key', async () => 5), 5);
});
