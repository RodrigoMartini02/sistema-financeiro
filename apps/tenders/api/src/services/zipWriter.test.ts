import assert from 'node:assert/strict';
import test from 'node:test';
import { openArchive } from './archiveReader';
import { writeZip, type ZipEntry } from './zipWriter';

async function zip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>) {
  const chunks: Buffer[] = [];
  for await (const chunk of writeZip(entries, new Date('2026-12-28T23:59:58-03:00'))) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test('monta um ZIP que abre com acento no nome, arquivo vazio e a ordem de entrada', async () => {
  const contents = [Buffer.from('%PDF-1.7 contrato'), Buffer.alloc(0), Buffer.from([0, 255, 10, 13])];
  const names = ['1 - Habilitação/01 - 8.2.1 - Contrato social.pdf', '2 - Declarações/01 - Não emprega menor.pdf', 'Ata.bin'];
  const archive = await openArchive(await zip(names.map((name, index) => ({ name, bytes: contents[index]! }))));
  assert.deepEqual(archive.names, names);
  for (const [index, name] of names.entries()) assert.deepEqual(await archive.read(name, 1_000), contents[index]);
  assert.deepEqual((await openArchive(await zip([]))).names, []);
});

test('pede um arquivo por vez, só depois de entregar o anterior', async () => {
  const steps: string[] = [];
  async function* entries() {
    for (const name of ['a', 'b']) {
      steps.push('lê ' + name);
      yield { name, bytes: Buffer.from(name) };
    }
  }
  for await (const chunk of writeZip(entries(), new Date())) if (chunk.length === 1) steps.push('entrega ' + chunk.toString());
  assert.deepEqual(steps, ['lê a', 'entrega a', 'lê b', 'entrega b']);
});
