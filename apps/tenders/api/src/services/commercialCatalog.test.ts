import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkedSelection, productInput } from './commercialInput';
import { readCommercialFile, withCommercialFiles } from './commercialFiles';
import type { TendersDb } from '../collector/database';
import type { ObjectStorage } from '../objectStorage';

const folder = randomUUID(),
  manual = randomUUID(),
  other = randomUUID();
const profile = {
  category: 'Aplicativos',
  billing: 'monthly',
  unit: 'Mês',
  included: false,
  service: 'other',
  technical: '',
  description: '',
  features: ['Pesquisa'],
  relatedIds: [other],
};
test('catálogo comercial permite combinar produtos e compartilhar folders, sem duplicar uma seleção', () => {
  const first = productInput.parse({
    name: 'Primeiro',
    code: 'mod-1',
    profile,
    archived: false,
    revision: 0,
    materialIds: [folder, manual],
  });
  const second = productInput.parse({ ...first, name: 'Outro', code: 'mod-2', materialIds: [folder] });
  assert.equal(first.code, 'MOD-1');
  assert.ok(first.materialIds.includes(second.materialIds[0]!));
  assert.equal(productInput.safeParse({ ...first, accountId: 1 }).success, false);
  assert.equal(productInput.safeParse({ ...first, materialIds: [folder, folder] }).success, false);
  const rows = [
    { id: manual, archived: false },
    { id: folder, archived: false },
  ];
  assert.deepEqual(
    checkedSelection([folder, manual], rows).map((x) => x.id),
    [folder, manual],
  );
  assert.throws(() => checkedSelection([folder, folder], rows));
  assert.throws(() => checkedSelection([other], rows));
  const archived = [{ id: folder, archived: true }];
  assert.throws(() => checkedSelection([folder], archived));
  assert.deepEqual(checkedSelection([folder], archived, [folder]), archived);
});
const file = {
  name: '../folder',
  data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
};
test('materiais conferem conteúdo, tipo e limites e geram referências independentes', async () => {
  const one = await readCommercialFile(file, 'folder');
  const two = await readCommercialFile(file, 'manual');
  assert.notEqual(one.info.id, two.info.id);
  assert.equal(one.info.name, 'folder.pdf');
  await assert.rejects(readCommercialFile(file, 'video'));
  await assert.rejects(
    readCommercialFile({ ...file, data: file.data.replace('application/pdf', 'image/png') }, 'folder'),
  );
  await assert.rejects(
    readCommercialFile({ ...file, data: 'data:video/mp4;base64,' + Buffer.alloc(30).toString('base64') }, 'video'),
  );
  await assert.rejects(
    readCommercialFile({ ...file, data: 'data:application/pdf;base64,' + 'A'.repeat(14000000) }, 'folder'),
  );
});
test('falha na transação remove só o arquivo novo do armazenamento privado', async () => {
  const uploads = [await readCommercialFile(file, 'folder')];
  const calls: string[] = [];
  const storage = {
    putObject: async (key: string) => {
      calls.push(key);
    },
    deleteObject: async (key: string) => {
      calls.push(key);
    },
  } as unknown as ObjectStorage;
  const db = {
    transaction: async () => {
      throw Error('falha');
    },
  } as unknown as TendersDb;
  await assert.rejects(
    withCommercialFiles(db, storage, 17, uploads, async () => true),
    /falha/,
  );
  assert.deepEqual(calls, Array(2).fill('commercial/17/' + uploads[0]!.info.id));
});
