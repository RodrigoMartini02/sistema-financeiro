import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkedSelection, productInput } from './commercialInput';
import { readCommercialFile, readProductFiles, withCommercialFiles } from './commercialFiles';
import type { TendersDb } from '../collector/database';
import type { ObjectStorage } from '../objectStorage';

const folder = randomUUID(),
  manual = randomUUID(),
  other = randomUUID();
test('catálogo exige só nome e revisão e permite compartilhar arquivos sem repetir a seleção', () => {
  const first = productInput.parse({
    name: 'Primeiro',
    archived: false,
    revision: 0,
    materialIds: [folder, manual],
  });
  const second = productInput.parse({ ...first, name: 'Outro', materialIds: [folder] });
  assert.equal(first.description, '');
  for (const invalid of [
    { code: 'A' },
    { profile: {} },
    { name: ' ' },
    { description: 'x'.repeat(6001) },
    { uploads: Array(99).fill({ name: 'f.pdf', data: 'a' }) },
  ]) {
    assert.equal(productInput.safeParse({ ...first, ...invalid }).success, false);
  }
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
  name: '../folder.pdf',
  data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
};
test('materiais conferem conteúdo, tipo e limites e geram referências independentes', async () => {
  const [one] = await readProductFiles([file]);
  assert.ok(one);
  await assert.rejects(readProductFiles([{ ...file, name: 'folder.jpg' }]), /folder.jpg/);
  const two = await readCommercialFile(file, 'file');
  assert.notEqual(one.info.id, two.info.id);
  assert.equal(one.info.name, 'folder.pdf');
  assert.equal((await readCommercialFile(file, 'pdf')).info.mime, 'application/pdf');
  const video = {
    name: 'treinamento.mp4',
    data: 'data:video/mp4;base64,' + Buffer.from('0000ftypisom0000000000000000').toString('base64'),
  };
  await assert.rejects(readCommercialFile(video, 'pdf'));
  await assert.rejects(
    readCommercialFile(
      {
        ...file,
        data: file.data.replace(
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ),
      },
      'pdf',
    ),
  );
  await assert.rejects(readProductFiles([{ ...video, name: 'treinamento.pdf' }]));
  await assert.rejects(
    readProductFiles([
      {
        ...file,
        name: 'material.pdf',
        data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4').toString('base64'),
      },
    ]),
  );
  await assert.rejects(
    readCommercialFile({ ...file, data: file.data.replace('application/pdf', 'image/png') }, 'file'),
  );
  await assert.rejects(
    readCommercialFile({ ...file, data: 'data:video/mp4;base64,' + Buffer.alloc(30).toString('base64') }, 'file'),
  );
  await assert.rejects(
    readCommercialFile({ ...file, data: 'data:application/pdf;base64,' + 'A'.repeat(14000000) }, 'file'),
  );
});
test('falha na transação remove só o arquivo novo do armazenamento privado', async () => {
  const uploads = [await readCommercialFile(file, 'file')];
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
