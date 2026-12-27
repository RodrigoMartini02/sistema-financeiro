import { crc32 } from 'node:zlib';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { sourceStatusError } from './sourceErrors';

export interface SourceVersion {
  etag?: string;
  lastModified?: string;
}

export interface MunicipalSourceOptions {
  previousVersion?: SourceVersion;
  onVersion?: (version: SourceVersion, unchanged: boolean) => void;
  /** Ajuste que a fonte fez nos dados (ex.: reenvio descartado), somado aos detalhes da execução. */
  onAdjustment?: (detail: string, amount: number) => void;
}

export function requestMunicipalFile(url: string, fetcher: typeof fetch, version?: SourceVersion): Promise<Response> {
  const headers = new Headers();
  if (version?.etag) headers.set('If-None-Match', version.etag);
  if (version?.lastModified) headers.set('If-Modified-Since', version.lastModified);
  return fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
}

export function readMunicipalVersion(headers: Headers): SourceVersion {
  const etag = headers.get('etag');
  const lastModified = headers.get('last-modified');
  return {
    ...(etag && /^(?:W\/)?"[^"\r\n]{1,150}"$/.test(etag) ? { etag } : {}),
    ...(lastModified && Number.isFinite(Date.parse(lastModified)) ? { lastModified: new Date(lastModified).toUTCString() } : {}),
  };
}

export async function readMunicipalFile(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    const message = `Arquivo da fonte municipal inválido ou acima do limite. HTTP ${response.status}.`;
    throw response.ok ? new Error(message) : sourceStatusError(message, response.status);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('O arquivo da fonte municipal excedeu o limite.');
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function readZipEntry(zip: ZipFile, entry: Entry, limit: number): Promise<Buffer> {
  if (entry.uncompressedSize > limit) throw new Error('A tabela expandida da fonte municipal excedeu o limite.');
  const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) => {
    zip.openReadStream(entry, (error, readable) => {
      if (error || !readable) reject(error ?? new Error('Tabela inacessível no ZIP da fonte municipal.'));
      else resolve(readable);
    });
  });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new Error('A tabela expandida da fonte municipal excedeu o limite.');
    chunks.push(buffer);
  }
  const contents = Buffer.concat(chunks, size);
  if (crc32(contents) !== entry.crc32) throw new Error('A tabela do ZIP falhou na validação de integridade.');
  return contents;
}

/** Reads only the requested entry and never extracts files to disk. */
export async function readMunicipalZipEntry(buffer: Buffer, name: string, limit: number): Promise<Buffer> {
  let contents: Buffer | undefined;
  await visitMunicipalZipEntries(buffer, (entry) => entry.toLowerCase() === name.toLowerCase(), limit, (data) => {
    if (contents) throw new Error('O pacote da fonte municipal contém uma tabela duplicada.');
    contents = data;
  });
  if (!contents) throw new Error(`O pacote da fonte municipal está sem ${name}.`);
  return contents;
}

/** Processes matching entries one at a time inside a shared decompressed byte budget. */
export function visitMunicipalZipEntries(
  buffer: Buffer,
  matchesName: (name: string) => boolean,
  limit: number,
  visit: (data: Buffer) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error('ZIP da fonte municipal inválido.'));
      let total = 0;
      let entries = 0;
      const fail = (cause: Error) => {
        zip.close();
        reject(cause);
      };
      zip.on('error', fail);
      zip.once('end', () => resolve(entries));
      zip.on('entry', (entry) => {
        if (!matchesName(entry.fileName)) return zip.readEntry();
        readZipEntry(zip, entry, limit - total).then((data) => {
          total += data.length;
          entries++;
          visit(data);
          zip.readEntry();
        }).catch(fail);
      });
      zip.readEntry();
    });
  });
}
