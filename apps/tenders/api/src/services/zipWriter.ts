import { crc32 } from 'node:zlib';

export interface ZipEntry { name: string; bytes: Uint8Array }

const UTF8_NAMES = 0x0800;
const VERSION = 20;

/** Data e hora no formato do ZIP, que não guarda fuso: vale o horário de Brasília. */
function dosTimestamp(date: Date): { time: number; day: number } {
  const part = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(part.find((entry) => entry.type === type)?.value ?? 0);
  return {
    time: read('hour') << 11 | read('minute') << 5 | read('second') >> 1,
    day: Math.max(0, read('year') - 1980) << 9 | read('month') << 5 | read('day'),
  };
}

/**
 * Monta um ZIP sem compressão (PDF e imagem já vêm comprimidos), um arquivo por vez: só o arquivo da vez fica na memória.
 * Sem ZIP64: quem chama limita o total a bem menos de 4 GB.
 */
export async function* writeZip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>, date: Date): AsyncGenerator<Buffer> {
  const { time, day } = dosTimestamp(date);
  const directory: Buffer[] = [];
  let offset = 0;
  for await (const { name, bytes } of entries) {
    const label = Buffer.from(name, 'utf8');
    // Os campos comuns ao cabeçalho do arquivo e ao índice do final.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(VERSION, 0);
    common.writeUInt16LE(UTF8_NAMES, 2);
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(day, 8);
    common.writeUInt32LE(crc32(bytes), 10);
    common.writeUInt32LE(bytes.byteLength, 14);
    common.writeUInt32LE(bytes.byteLength, 18);
    common.writeUInt16LE(label.length, 22);
    const header = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), common, label]);
    const position = Buffer.alloc(14);
    position.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 0x01, 0x02, VERSION, 0]), common, position, label]));
    offset += header.length + bytes.byteLength;
    yield header;
    yield Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length, 8);
  end.writeUInt16LE(directory.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  yield index;
  yield end;
}
