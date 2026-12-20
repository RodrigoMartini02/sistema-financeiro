import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { isDomScPdfUrl } from '../collector/domScLinks';
import { tceMaPdfLink } from '../collector/tceMaSource';
import { TCE_MA_SACOP } from '../collector/tceMaSacopSource';
import { tcePePdfLink } from '../collector/tcePeSource';
import { isTceRsDocumentLink } from '../collector/tceRsSource';
import { RequestInputError } from '../utils/requestInput';
import { isOfficialPncpUrl, servedPncpUrl } from '../pncpEndpoints';
import { isFederalDocumentLink } from './federalDocuments';
import { isPetropolisDocumentLink } from './municipalDocuments';
import { isNiteroiDocumentLink } from './municipalNoticeDocuments';

export const MAX_OFFICIAL_DOCUMENT_BYTES = 50 * 1024 * 1024;
export const OFFICIAL_DOCUMENT_TIMEOUT_MS = 45_000;
const PNCP_FILE_PATH = /^\/(?:api\/pncp|pncp-api)\/v1\/orgaos\/\d{14}\/(?:compras|contratos)\/\d{4}\/\d+(?:\/termos\/\d+)?\/arquivos\/\d+$/;

export interface OfficialDocument {
  sequence: number;
  title: string | null;
  typeName: string | null;
  publishedAt: string | null;
  url: string;
}

export function isOfficialDocumentUrl(raw: string): boolean {
  const url = URL.parse(raw);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return false;
  if (isOfficialPncpUrl(url)) return !url.search && PNCP_FILE_PATH.test(url.pathname);
  if (url.origin === TCE_MA_SACOP) {
    return !url.search && /^\/api\/v1\/mural\/documentos\/[1-9]\d{0,11}\/download$/.test(url.pathname);
  }
  if (url.origin === 'https://www.tcm.pa.gov.br') {
    return !url.search && /^\/mural-de-licitacoes\/licitacoes\/arquivo-s3\/[\w-]+\/[\w-]+$/.test(url.pathname);
  }
  return isFederalDocumentLink(url) || isPetropolisDocumentLink(url) || isTceRsDocumentLink(url)
    || isNiteroiDocumentLink(url) || isDomScPdfUrl(url) || tceMaPdfLink(raw) !== null || tcePePdfLink(raw) !== null;
}

export function officialDocumentDownloadId(url: string): string | null {
  return isOfficialDocumentUrl(url) ? createHash('sha256').update(url).digest('hex') : null;
}

export function parseOfficialDocumentId(value: unknown): string {
  if (typeof value !== 'string' || !/^[\da-f]{64}$/.test(value)) {
    throw new RequestInputError('Arquivo oficial indisponível.', 404);
  }
  return value;
}

export function officialDocumentOrThrow(files: OfficialDocument[], downloadId: string): OfficialDocument {
  const file = files.find((candidate) => officialDocumentDownloadId(candidate.url) === downloadId);
  if (!file) throw new RequestInputError('Arquivo oficial indisponível.', 404);
  return file;
}

const fileSignatures = [
  { bytes: Buffer.from('%PDF-'), extension: 'pdf', contentType: 'application/pdf' },
  { bytes: Buffer.from([0x50, 0x4b, 0x03, 0x04]), extension: 'zip', contentType: 'application/zip' },
  { bytes: Buffer.from([0x50, 0x4b, 0x05, 0x06]), extension: 'zip', contentType: 'application/zip' },
  { bytes: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), extension: 'bin', contentType: 'application/octet-stream' },
  { bytes: Buffer.from([0xff, 0xd8, 0xff]), extension: 'jpg', contentType: 'image/jpeg' },
  { bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), extension: 'png', contentType: 'image/png' },
  { bytes: Buffer.from('GIF8'), extension: 'gif', contentType: 'image/gif' },
  { bytes: Buffer.from('Rar!\x1a\x07'), extension: 'rar', contentType: 'application/vnd.rar' },
  { bytes: Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]), extension: '7z', contentType: 'application/x-7z-compressed' },
  { bytes: Buffer.from('{\\rtf'), extension: 'rtf', contentType: 'application/rtf' },
];

export function fileFormat(prefix: Buffer, contentType: string) {
  const signature = fileSignatures.find(({ bytes }) => prefix.subarray(0, bytes.length).equals(bytes));
  if (signature) return signature;
  if (/^text\/(plain|csv)$/.test(contentType) && prefix.length > 0 && !/[<\u0000]/.test(prefix.toString('utf8'))) {
    return { extension: contentType === 'text/csv' ? 'csv' : 'txt', contentType };
  }
  throw new RequestInputError('A fonte não retornou um formato de arquivo aceito.', 502);
}

export function fileName(document: Pick<OfficialDocument, 'title' | 'sequence'>, extension: string, header: string | null): string {
  const original = header?.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;]*))/i);
  const label = (original?.[1] || original?.[2] || document.title || `documento-${document.sequence}`)
    .replace(/[\u0000-\u001f\u007f/\\<>:"|?*]/g, '_').trim().slice(0, 145);
  const base = label || `documento-${document.sequence}`;
  const suffix = base.match(/\.([a-z\d]{1,8})$/i)?.[1]?.toLowerCase();
  const compatible = suffix === extension || (extension === 'zip' && ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(suffix ?? ''))
    || (extension === 'bin' && ['doc', 'xls', 'ppt'].includes(suffix ?? ''));
  return compatible ? base : `${base}.${extension}`;
}

export async function fetchOfficialDocument(url: string, signal: AbortSignal, fetcher: typeof fetch): Promise<globalThis.Response> {
  for (let hop = 0; hop <= 2; hop += 1) {
    if (!isOfficialDocumentUrl(url)) throw new RequestInputError('Endereço oficial do arquivo indisponível.', 404);
    // O arquivo guarda o endereço como o PNCP publicou; a busca usa a origem configurada.
    const response = await fetcher(servedPncpUrl(url), { signal, redirect: 'manual' });
    const next = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !next) return response;
    await response.body?.cancel();
    const target = URL.parse(next, url);
    if (!target || !isOfficialDocumentUrl(target.href)) break;
    url = target.href;
  }
  throw new RequestInputError('A fonte redirecionou o arquivo para um endereço indisponível.', 502);
}

export async function sendOfficialDocument(
  res: Response,
  document: OfficialDocument,
  fetcher: typeof fetch = fetch,
  maxBytes = MAX_OFFICIAL_DOCUMENT_BYTES,
): Promise<void> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  res.once('close', stop);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(OFFICIAL_DOCUMENT_TIMEOUT_MS)]);
  try {
    const upstream = await fetchOfficialDocument(document.url, signal, fetcher);
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel();
      if (upstream.status === 404 || upstream.status === 410) throw new RequestInputError('Arquivo oficial indisponível.', 404);
      throw new RequestInputError('A fonte oficial está indisponível agora.', 502);
    }
    const tooLarge = () => new RequestInputError('O arquivo excede o limite de download.', 413);
    if (Number(upstream.headers.get('content-length')) > maxBytes) {
      await upstream.body.cancel();
      throw tooLarge();
    }
    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    try {
      let bytes = 0;
      while (bytes < 512) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > maxBytes) throw tooLarge();
        chunks.push(part.value);
      }
      const prefix = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.subarray(0, 512)))).subarray(0, 512);
      const format = fileFormat(prefix, (upstream.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase());
      async function* content() {
        yield* chunks;
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          yield part.value;
        }
      }
      let total = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          total += chunk.length;
          if (total > maxBytes) callback(tooLarge());
          else callback(null, chunk);
        },
      });
      res.attachment(fileName(document, format.extension, upstream.headers.get('content-disposition')));
      res.setHeader('Content-Type', format.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      await pipeline(Readable.from(content()), limit, res, { signal });
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  } catch (error) {
    if (res.headersSent || res.destroyed) {
      if (!res.destroyed) res.destroy();
      return;
    }
    if (error instanceof RequestInputError) throw error;
    throw new RequestInputError('Não foi possível baixar o arquivo da fonte oficial agora.', 502);
  } finally {
    res.off('close', stop);
  }
}
