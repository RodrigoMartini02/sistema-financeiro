import { and, eq } from 'drizzle-orm';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  withRollback,
} from '../collector/dbTestSupport';
import { commercialFiles, commercialMaterials, commercialProducts } from '../db/schema';
import { randomUUID } from 'node:crypto';
import {
  getProduct,
  listCatalog,
  listProducts,
  saveProduct,
  selectMaterials,
  selectProducts,
} from './commercialCatalog';
import { commercialDownload, commercialPreview } from './commercialFiles';
import { productInput } from './commercialInput';
import { sampleProduct } from './commercialFixtures.testHelpers';
import { createMemoryStorage } from '../objectStorageTestSupport';

const filters = { page: 0, archived: 'false', q: '' } as const;
const file = {
  name: 'Manual.pdf',
  data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
};

describe('Catálogo por conta', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('chaves cruzadas não dão acesso a materiais, arquivos nem produtos', () =>
    withRollback(async (db) => {
      const { accountId: a } = await createTestAccount(db, 'catalogo'),
        { accountId: b } = await createTestAccount(db, 'outra');
      const id = randomUUID(),
        fileId = randomUUID();
      await db
        .insert(commercialFiles)
        .values({ accountId: a, id: fileId, name: 'folder.pdf', size: 100, mime: 'application/pdf' });
      await db.insert(commercialMaterials).values({ accountId: a, id, name: 'Folder', kind: 'folder', fileId });
      const input = productInput.parse({ name: 'Produto', revision: 0, materialIds: [id] });
      const first = await saveProduct(db, null, a, undefined, input);
      const second = await saveProduct(db, null, a, undefined, input);
      await assert.rejects(saveProduct(db, null, b, undefined, input));
      await assert.rejects(getProduct(db, b, first.id), { status: 404 });
      await assert.rejects(saveProduct(db, null, b, first.id, { ...input, materialIds: [], revision: 1 }));
      await assert.rejects(selectMaterials(db, b, [id]));
      await assert.rejects(commercialDownload(db, null, b, fileId), { status: 404 });
      await assert.rejects(commercialPreview(db, null, b, fileId), { status: 404 });
      assert.deepEqual(await listCatalog(db, b, filters), []);
      assert.deepEqual(
        (await listCatalog(db, a, filters)).map((row) => row.materialCount),
        [1, 1],
      );
      await saveProduct(db, null, a, first.id, { ...input, materialIds: [], revision: 1 });
      assert.equal((await getProduct(db, a, first.id)).materials.length, 0);
      assert.equal((await getProduct(db, a, second.id)).materials[0]?.id, id);
      await db
        .update(commercialMaterials)
        .set({ archived: true })
        .where(and(eq(commercialMaterials.accountId, a), eq(commercialMaterials.id, id)));
      await assert.rejects(saveProduct(db, null, a, undefined, input), { status: 400 });
      await saveProduct(db, null, a, second.id, { ...input, revision: 1 });
      assert.equal((await getProduct(db, a, second.id)).materials[0]?.archived, true);
    }));

  test('edição comercial mantém cobrança e dados técnicos, sem atribuí-los a novas fichas', () =>
    withRollback(async (db) => {
      const { accountId: a } = await createTestAccount(db, 'legado');
      const legacy = sampleProduct('M-1', 'hour', true);
      legacy.profile.technical = 'Interno';
      legacy.profile.features = ['Integração'];
      legacy.profile.relatedIds = [randomUUID()];
      await db.insert(commercialProducts).values({ accountId: a, ...legacy });
      const input = productInput.parse({ name: 'Novo', description: 'Descrição', revision: 0 });
      const fresh = await saveProduct(db, null, a, undefined, input);
      await assert.rejects(selectProducts(db, a, [fresh.id]));
      await saveProduct(db, null, a, legacy.id, { ...input, revision: 1 });
      await assert.rejects(saveProduct(db, null, a, legacy.id, { ...input, revision: 1 }), { status: 409 });
      const expected = {
        ...legacy,
        name: input.name,
        revision: 2,
        profile: { ...legacy.profile, description: input.description },
      };
      assert.deepEqual(await listProducts(db, a, filters), [expected]);
      assert.deepEqual(await selectProducts(db, a, [legacy.id]), [expected]);
      assert.equal((await listCatalog(db, a, filters)).length, 2);
    }));

  test('falha parcial e conflito desfazem só os novos uploads e permitem tentar de novo', () =>
    withRollback(async (db) => {
      const { accountId: a } = await createTestAccount(db, 'anexos');
      let writes = 0;
      const { objects, storage } = createMemoryStorage(() => ++writes === 2);
      const input = productInput.parse({
        name: 'Testes',
        revision: 0,
        uploads: [file, { ...file, name: 'B.pdf' }],
      });
      await assert.rejects(saveProduct(db, storage, a, undefined, input), /R2/);
      assert.equal(objects.size, 0);
      assert.deepEqual(await listCatalog(db, a, filters), []);
      const saved = await saveProduct(db, storage, a, undefined, input);
      const product = await getProduct(db, a, saved.id);
      assert.equal(product.materials.length, 2);
      const attachment = product.materials[0]!;
      assert.equal(attachment.kind, 'file');
      const preview = await commercialPreview(db, storage, a, attachment.file.id);
      assert.equal(preview.name, 'B.pdf');
      await assert.rejects(saveProduct(db, storage, a, saved.id, { ...input, revision: 2 }), { status: 409 });
      assert.equal(objects.size, 2);
    }));
});
