import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  withRollback,
} from '../collector/dbTestSupport';
import { commercialFiles, commercialMaterials } from '../db/schema';
import { randomUUID } from 'node:crypto';
import { saveProduct, selectMaterials, selectProducts } from './commercialCatalog';
import { commercialDownload } from './commercialFiles';
import type { ProductInput } from './commercialInput';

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
      const input: ProductInput = {
        name: 'Produto',
        code: 'PRD',
        materialIds: [id],
        profile: {
          category: 'App',
          unit: 'Mês',
          billing: 'monthly',
          service: 'other',
          included: false,
          technical: '',
          description: '',
          features: [],
          relatedIds: [],
        },
        archived: false,
        revision: 0,
      };
      const first = await saveProduct(db, a, undefined, input);
      await saveProduct(db, a, undefined, { ...input, code: 'OUTRO' });
      await assert.rejects(saveProduct(db, b, undefined, input));
      await assert.rejects(selectProducts(db, b, [first.id]));
      await assert.rejects(selectMaterials(db, b, [id]));
      await assert.rejects(commercialDownload(db, null, b, fileId), { status: 404 });
      assert.deepEqual((await selectProducts(db, a, [first.id]))[0]?.materialIds, [id]);
    }));
});
