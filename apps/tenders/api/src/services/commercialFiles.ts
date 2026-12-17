import { randomUUID } from 'node:crypto';
import { and, eq, exists, or } from 'drizzle-orm';
import { fromBuffer, type Entry } from 'yauzl';
import type { ObjectStorage } from '../objectStorage';
import { commercialFiles, commercialMaterials, quoteRevisions } from '../db/schema';
import type { TendersDb } from '../collector/database';
import { RequestInputError } from '../utils/requestInput';
import { contentDispositionFor, readDocumentUpload, sanitizeFileName } from './documentUpload';
import { signDocumentFileLink } from './vaultFiles';
import { unavailable, type FileInfo, type Upload } from './commercialInput';

const wordMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const slidesMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
type CommercialFile = { info: FileInfo; bytes: Uint8Array };
const invalid = () => new RequestInputError('O conteúdo, formato ou tamanho do arquivo é inválido.');
function inspectOffice(bytes: Buffer, part: string) {
  return new Promise<void>((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(invalid());
      const names = new Set<string>();
      let size = 0;
      const stop = () => {
        zip.close();
        reject(invalid());
      };
      zip.on('error', stop);
      zip.on('entry', (entry: Entry) => {
        size += entry.uncompressedSize;
        if (
          names.size >= 2000 ||
          size > 150 * 1024 * 1024 ||
          entry.isEncrypted() ||
          names.has(entry.fileName) ||
          /vbaProject\.bin$/i.test(entry.fileName)
        )
          return stop();
        names.add(entry.fileName);
        zip.readEntry();
      });
      zip.on('end', () => {
        zip.close();
        if (!names.has(part) || !names.has('[Content_Types].xml')) return reject(invalid());
        resolve();
      });
      zip.readEntry();
    });
  });
}
export async function readCommercialFile(file: Upload, kind: 'file' | 'pdf'): Promise<CommercialFile> {
  const id = randomUUID();
  const mime = /^data:([^;,]+);base64,/.exec(file.data.slice(0, 140))?.[1];
  if (!mime) throw invalid();
  const video = mime === 'video/mp4';
  const word = mime === wordMime;
  if (video || word || mime === slidesMime) {
    if (kind === 'pdf') throw invalid();
    const encoded = file.data.slice(file.data.indexOf(',') + 1);
    if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)) throw invalid();
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length < 24 || bytes.length > (video ? 25 : 10) * 1024 * 1024) throw invalid();
    if (video) {
      if (
        bytes.toString('ascii', 4, 8) !== 'ftyp' ||
        !['isom', 'mp41', 'mp42', 'M4V ', 'iso2', 'avc1'].includes(bytes.toString('ascii', 8, 12))
      )
        throw invalid();
    } else await inspectOffice(bytes, word ? 'word/document.xml' : 'ppt/presentation.xml');
    return {
      bytes,
      info: {
        id,
        mime,
        size: bytes.byteLength,
        name: sanitizeFileName(file.name, video ? 'mp4' : word ? 'docx' : 'pptx'),
      },
    };
  }
  const upload = readDocumentUpload(file);
  if (kind === 'pdf' && upload.extension !== 'pdf') throw invalid();
  if (upload.extension === 'pdf' && !Buffer.from(upload.bytes.subarray(-1024)).includes('%%EOF')) throw invalid();
  return {
    bytes: upload.bytes,
    info: { id, name: upload.fileName, mime: upload.contentType, size: upload.bytes.byteLength },
  };
}
export async function readProductFiles(files: Upload[]) {
  const result: CommercialFile[] = [];
  let total = 0;
  for (const file of files) {
    try {
      const upload = await readCommercialFile(file, 'file');
      const name = file.name.toLowerCase().replace(/\.jpeg$/, '.jpg');
      if (!name.endsWith(upload.info.name.slice(upload.info.name.lastIndexOf('.')))) throw invalid();
      total += upload.bytes.byteLength;
      result.push(upload);
    } catch (error) {
      if (error instanceof RequestInputError) throw new RequestInputError(file.name + ' — ' + error.message);
      throw error;
    }
    // O corpo JSON de 50 MB inclui a expansão do base64.
    if (total > 36 * 1024 * 1024) throw new RequestInputError('Envie até 36 MB de arquivos por vez.');
  }
  return result;
}

function storage(files: ObjectStorage | null) {
  if (!files) throw new RequestInputError('Armazenamento indisponível.', 503);
  return files;
}
const key = (account: number, id: string) => 'commercial/' + account + '/' + id;

export async function withCommercialFiles<T>(
  db: TendersDb,
  files: ObjectStorage | null,
  account: number,
  uploads: CommercialFile[],
  work: (tx: TendersDb) => Promise<T>,
) {
  const stored: string[] = [];
  try {
    for (const file of uploads) {
      const path = key(account, file.info.id);
      await storage(files).putObject(path, file.bytes, file.info.mime, {
        cacheControl: 'private, no-store',
        contentDisposition: contentDispositionFor(file.info.name).replace(/^inline/, 'attachment'),
      });
      stored.push(path);
    }
    return await db.transaction(async (tx) => {
      if (uploads.length)
        await tx.insert(commercialFiles).values(uploads.map((file) => ({ ...file.info, accountId: account })));
      return work(tx);
    });
  } catch (error) {
    const cleanup = await Promise.allSettled(stored.map((path) => storage(files).deleteObject(path)));
    if (cleanup.some((r) => r.status === 'rejected'))
      console.warn('Falha ao remover arquivo comercial temporário.');
    throw error;
  }
}

export async function commercialDownload(db: TendersDb, files: ObjectStorage | null, account: number, id: string) {
  const [file] = await db
    .select({ name: commercialFiles.name })
    .from(commercialFiles)
    .where(and(eq(commercialFiles.accountId, account), eq(commercialFiles.id, id)));
  if (!file) throw unavailable();
  const link = await signDocumentFileLink(storage(files), key(account, id));
  return { ...file, ...link };
}

export async function commercialPreview(db: TendersDb, files: ObjectStorage | null, account: number, id: string) {
  const [file] = await db
    .select({ name: commercialFiles.name, mime: commercialFiles.mime, size: commercialFiles.size })
    .from(commercialFiles)
    .where(
      and(
        eq(commercialFiles.accountId, account),
        eq(commercialFiles.id, id),
        or(
          exists(
            db
              .select({ id: commercialMaterials.id })
              .from(commercialMaterials)
              .where(
                and(
                  eq(commercialMaterials.accountId, account),
                  eq(commercialMaterials.fileId, commercialFiles.id),
                ),
              ),
          ),
          exists(
            db
              .select({ id: quoteRevisions.id })
              .from(quoteRevisions)
              .where(and(eq(quoteRevisions.accountId, account), eq(quoteRevisions.pdfId, commercialFiles.id))),
          ),
        ),
      ),
    )
    .limit(1);
  if (!file || !['application/pdf', 'image/jpeg', 'image/png', 'video/mp4'].includes(file.mime))
    throw unavailable();
  const bytes = await storage(files).getObject(key(account, id));
  if (!bytes || file.size !== bytes.byteLength) throw unavailable();
  return { ...file, bytes };
}
