import type { Readable } from 'node:stream';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';

const MAX_ENTRIES = 2_000;

export interface Archive {
  names: string[];
  /** Os bytes do arquivo; nulo quando tem senha ou passa do limite. */
  read(name: string, maxBytes: number): Promise<Buffer | null>;
}

async function readEntry(zip: ZipFile, entry: Entry, maxBytes: number): Promise<Buffer | null> {
  if (entry.isEncrypted() || entry.uncompressedSize > maxBytes) return null;
  const stream = await new Promise<Readable>((resolve, reject) => {
    zip.openReadStream(entry, (error, readable) => {
      if (error || !readable) reject(error ?? new Error('Arquivo inacessível no ZIP.'));
      else resolve(readable);
    });
  });
  // O yauzl interrompe a leitura se o conteúdo passar do tamanho declarado, já conferido acima.
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/** Abre um ZIP só na memória. Os nomes de dentro servem de rótulo e nunca viram caminho de arquivo. */
export function openArchive(bytes: Buffer): Promise<Archive> {
  return new Promise((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) {
        reject(error ?? new Error('ZIP inválido.'));
        return;
      }
      const entries = new Map<string, Entry>();
      zip.on('error', reject);
      zip.on('entry', (entry: Entry) => {
        if (entries.size >= MAX_ENTRIES) {
          reject(new Error('ZIP com arquivos demais.'));
          return;
        }
        if (!entry.fileName.endsWith('/')) entries.set(entry.fileName, entry);
        zip.readEntry();
      });
      zip.once('end', () => resolve({
        names: [...entries.keys()],
        read: async (name, maxBytes) => {
          const entry = entries.get(name);
          return entry ? readEntry(zip, entry, maxBytes) : null;
        },
      }));
      zip.readEntry();
    });
  });
}
