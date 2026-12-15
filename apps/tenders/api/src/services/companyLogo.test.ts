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
});

test('logotipo: aceita até 5 MB e preserva a imagem anterior se a troca falhar', async () => {
  const { storage, objects } = createMemoryStorage();
  const key = 'empresas/42/logo';
  const limit = 5 * 1024 * 1024;
  const bytes = Buffer.alloc(limit + 1);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  const image = `data:image/jpeg;base64,${bytes.subarray(0, limit).toString('base64')}`;
  await changeCompanyLogo(storage, 42, { image });
  const saved = objects.get(key);
  assert.equal(saved?.byteLength, limit);

  await assert.rejects(changeCompanyLogo(storage, 42, { image: `data:image/jpeg;base64,${bytes.toString('base64')}` }), {
    status: 400, message: 'A imagem deve ter no máximo 5 MB.',
  });
  const mismatched = 'data:image/png;base64,/9j/4A==';
  const webp = 'data:image/webp;base64,UklGRgAAAABXRUJQ';
  for (const invalid of [mismatched, webp]) {
    await assert.rejects(changeCompanyLogo(storage, 42, { image: invalid }), {
      status: 400, message: 'Selecione um logotipo JPG ou PNG válido.',
    });
  }

  await assert.rejects(changeCompanyLogo({
    ...storage,
    async signedGetUrl() { throw new Error('Falha ao assinar'); },
  }, 42, { image: 'data:image/jpeg;base64,/9j/4A==' }), { message: 'Falha ao assinar' });
  assert.strictEqual(objects.get(key), saved);
});
