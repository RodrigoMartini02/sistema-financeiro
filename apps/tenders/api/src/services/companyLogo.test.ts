import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { changeCompanyLogo, readCompanyLogo } from './companyLogo';

test('logotipo: a conta lê, troca e remove apenas o próprio objeto privado', async () => {
  const { storage, objects, metadata } = createMemoryStorage();
  const image = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
  assert.deepEqual(await readCompanyLogo(storage, 42), { available: true, url: null });
  assert.match((await changeCompanyLogo(storage, 42, { image })).url ?? '', /^memory:\/\/empresas\/42\/logo\?expires=\d+$/);
  assert.deepEqual(metadata.get('empresas/42/logo'), {
    contentType: 'image/jpeg', contentDisposition: 'inline', cacheControl: 'private, no-store',
  });
  assert.equal((await readCompanyLogo(storage, 43)).url, null);
  await changeCompanyLogo(storage, 43, undefined, true);
  assert.ok(objects.has('empresas/42/logo'));
  await changeCompanyLogo(storage, 42, undefined, true);
  assert.equal((await readCompanyLogo(storage, 42)).url, null);
  await assert.rejects(changeCompanyLogo(storage, 42, { image: 'data:image/png;base64,/9j/4A==' }), { status: 400 });
});
