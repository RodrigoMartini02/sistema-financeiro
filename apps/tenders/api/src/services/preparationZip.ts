import { crc32 } from 'node:zlib';

// ZIP32 sem recompressão. Apenas uma via do cofre em memória por vez.
export async function* streamPackage(
  files: readonly { id: number; name: string }[],
  read: (id: number) => Promise<Uint8Array>,
) {
  const directory: Buffer[] = [];
  let offset = 0;
  const folders = new Map<string, string>();
  for (const file of files) {
    const [category = 'Documentos', ...rest] = file.name.split('/');
    const clean = (text: string) =>
      text
        .normalize('NFC')
        .replace(/[^\p{L}\p{N} ._-]/gu, '_')
        .replace(/\.{2,}/g, '_')
        .replace(/^[. ]+|[. ]+$/g, '')
        .slice(0, 150);
    if (!folders.has(category))
      folders.set(category, String(folders.size + 1).padStart(2, '0') + '_' + (clean(category) || 'Documentos'));
    const name = Buffer.from(folders.get(category) + '/' + file.id + '_' + (clean(rest.join('_')) || 'arquivo'));
    const bytes = await read(file.id);
    if (offset + bytes.length > 0xffff0000) throw new Error('Pacote grande demais');
    const record = Buffer.alloc(30);
    record.writeUInt32LE(0x04034b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(0x0800, 6);
    record.writeUInt16LE(33, 12);
    record.writeUInt32LE(crc32(bytes), 14);
    record.writeUInt32LE(bytes.length, 18);
    record.writeUInt32LE(bytes.length, 22);
    record.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    record.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);
    offset += record.length + name.length + bytes.length;
    yield record;
    yield name;
    yield bytes;
  }
  const ending = Buffer.alloc(22);
  ending.writeUInt32LE(0x06054b50, 0);
  ending.writeUInt16LE(files.length, 8);
  ending.writeUInt16LE(files.length, 10);
  const central = Buffer.concat(directory);
  ending.writeUInt32LE(central.length, 12);
  ending.writeUInt32LE(offset, 16);
  yield central;
  yield ending;
}
