import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { companyLogoKey } from './companyLogo';
import { addStudioImage, studioImage } from './documentStudio';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xHHsAAAAASUVORK5CYII=';
const image = 'data:image/png;base64,' + png;

test('imagens do corpo e do timbrado ficam na conta, sem devolver a chave de armazenamento', async () => {
  const { storage, objects } = createMemoryStorage();
  const { hash } = await addStudioImage(storage, 42, { image });
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(await addStudioImage(storage, 42, { image }), { hash });
  assert.equal(objects.size, 1);
  assert.equal((await studioImage(storage, 42, hash)).toString('base64'), png);
  await assert.rejects(studioImage(storage, 43, hash), { status: 404 });
  await assert.rejects(studioImage(storage, 42, '../logo'), { status: 404 });
  await assert.rejects(addStudioImage(storage, 42, { image:'data:image/png;base64,AAAA' }), { status: 400 });
  await assert.rejects(addStudioImage(null, 42, { image }), { status: 503 });
});

test('logo da folha A4 usa o cadastro da própria empresa', async () => {
  const { storage } = createMemoryStorage();
  await storage.putObject(companyLogoKey(14), Buffer.from(png,'base64'), 'image/png');
  assert.equal((await studioImage(storage, 14, 'logo')).toString('base64'), png);
  await assert.rejects(studioImage(storage, 15, 'logo'), { status: 404 });
});
