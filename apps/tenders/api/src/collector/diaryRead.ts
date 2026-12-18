import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { DiaryArchive } from '../contractStore/diaryArchives';
import type { ObjectStorage } from '../objectStorage';
import { diaryPdfPage, evidenceForDiaryAct, flushDiaryPdfContext, type DiaryEvidence, type DiaryPdfContext } from './diaryEvidence';
import { mergeDiaryAct, readDomScArchiveJson, type DiaryAct } from './domScArchive';
import { visitMunicipalZipEntries } from './municipalSourceIo';

const execute = promisify(execFile);
const MAX_ZIP_BYTES = 64 * 1024 ** 2;
const MAX_JSON_BYTES = 256 * 1024 ** 2;
const MAX_PDF_BYTES = 256 * 1024 ** 2;
const MAX_PAGES = 3000;
const MAX_ACTS = 30_000;
const MAX_OCR_PAGES = 20;

export interface DiaryExtraction {
  bytes: number;
  acts: DiaryEvidence[];
  conflicted: string[];
  unreadablePages: number[];
  invalid: number;
  ocrCursor?: number;
}

async function downloadOriginal(storage: ObjectStorage, archive: DiaryArchive, file: string, signal: AbortSignal) {
  const source = await storage.openObject?.(archive.key, signal);
  if (!source) throw new Error('Original do diário indisponível.');
  const limit = archive.format === 'zip' ? MAX_ZIP_BYTES : MAX_PDF_BYTES;
  const hash = createHash('sha256');
  let bytes = 0;
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > limit) return callback(new Error('O original excede o limite de processamento.'));
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(source, verify, createWriteStream(file, { flags: 'wx' }), { signal });
  if (hash.digest('hex') !== archive.sha256) throw new Error('O SHA-256 do original diverge da chave.');
  return bytes;
}

export async function extractDomScDiary(buffer: Buffer, bytes = buffer.length): Promise<DiaryExtraction> {
  const byCode = new Map<string, { act: DiaryAct; evidence: DiaryEvidence }>();
  const conflicted = new Set<string>();
  let invalid = 0;
  const entries = await visitMunicipalZipEntries(buffer, (name) => /\.json$/i.test(name), MAX_JSON_BYTES, (data) => {
    const summary = readDomScArchiveJson(JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')), (act) => {
      if (byCode.size >= MAX_ACTS && !byCode.has(act.code)) throw new Error('O ZIP excede o limite de atos do lote.');
      const { text, ...metadata } = act;
      const evidence = evidenceForDiaryAct(metadata, 'SC', text ?? '', null);
      const previous = byCode.get(act.code);
      if (!previous) {
        byCode.set(act.code, { act: metadata, evidence });
        return;
      }
      const merged = mergeDiaryAct(previous.act, act);
      if (merged.conflict) conflicted.add(act.code);
      const { text: _raw, ...mergedMetadata } = merged.act;
      previous.act = mergedMetadata;
      previous.evidence = {
        ...previous.evidence, references: merged.act.references, kind: merged.act.kind, publishedAt: merged.act.publishedAt,
        city: merged.act.city, cityCode: merged.act.cityCode, agency: merged.act.agency, pdfUrl: merged.act.pdfUrl,
        municipalityConfirmed: Boolean(merged.act.cityCode),
        agencyCnpj: previous.evidence.agencyCnpj ?? evidence.agencyCnpj,
        supplierCnpj: previous.evidence.supplierCnpj ?? evidence.supplierCnpj,
        object: previous.evidence.object ?? evidence.object,
      };
    });
    invalid += summary.invalid;
  });
  if (!entries) throw new Error('O ZIP não contém os atos em JSON.');
  return { bytes, acts: [...byCode.values()].map(({ evidence }) => evidence), conflicted: [...conflicted], unreadablePages: [], invalid };
}

export type DiaryOcr = (file: string, page: number, directory: string, signal: AbortSignal) => Promise<string>;

/** Executáveis locais do operador. Cada leitura gera somente uma imagem temporária. */
export const readScannedDiaryPage: DiaryOcr = async (file, page, directory, signal) => {
  const image = join(directory, `page-${page}`);
  const pageString = String(page);
  try {
    await execute('pdftoppm', ['-f', pageString, '-l', pageString, '-r', '170', '-png', '-singlefile', file, image],
      { signal, timeout: 25_000, windowsHide: true, maxBuffer: 1024 * 1024 });
    const result = await execute('tesseract', [`${image}.png`, 'stdout', '-l', 'por'],
      { signal, timeout: 30_000, windowsHide: true, maxBuffer: 1024 * 1024 });
    return result.stdout;
  } finally {
    await rm(`${image}.png`, { force: true });
  }
};

async function extractDiaryPdf(file: string, archive: DiaryArchive, bytes: number, directory: string, signal: AbortSignal,
  ocr?: DiaryOcr, previous?: DiaryExtraction) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const assets = dirname(require.resolve('pdfjs-dist/package.json')).replaceAll('\\', '/');
  const task = getDocument({
    url: pathToFileURL(file).href, disableAutoFetch: true, disableStream: true, isEvalSupported: false,
    useSystemFonts: false, useWasm: false, disableFontFace: true,
    standardFontDataUrl: assets + '/standard_fonts/', cMapUrl: assets + '/cmaps/', cMapPacked: true,
  });
  const abort = () => void task.destroy().catch(() => undefined);
  signal.addEventListener('abort', abort, { once: true });
  const acts: DiaryEvidence[] = previous?.acts.slice() ?? [];
  const unreadablePages: number[] = [];
  let ocrPages = 0;
  let ocrAvailable = Boolean(ocr);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error('A edição excede o limite de páginas do lote.');
    const ocrCursor = previous?.ocrCursor ?? 0;
    const missing = previous?.unreadablePages;
    const pages = missing ? [...missing.filter((page) => page > ocrCursor), ...missing.filter((page) => page <= ocrCursor)]
      : Array.from({ length: pdf.numPages }, (_item, index) => index + 1);
    let lastOcr = ocrCursor;
    const context: DiaryPdfContext = {};
    const add = (act: DiaryEvidence) => {
      if (acts.length === MAX_ACTS) throw new Error('A edição excede o limite de atos do lote.');
      acts.push(act);
    };
    for (const index of pages) {
      signal.throwIfAborted();
      const page = await pdf.getPage(index);
      let text: string;
      try {
        const content = await page.getTextContent();
        text = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
      } finally {
        page.cleanup();
      }
      if (text.trim().length < 40 && ocr && ocrAvailable && ocrPages < MAX_OCR_PAGES) {
        ocrPages++;
        lastOcr = index;
        try {
          text = await ocr(file, index, directory, signal);
        } catch (error) {
          signal.throwIfAborted();
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') ocrAvailable = false;
        }
      }
      if (text.trim().length < 40) unreadablePages.push(index);
      else diaryPdfPage(archive, index, text, add, context);
    }
    flushDiaryPdfContext(archive, context, add);
    return { bytes, acts, unreadablePages, conflicted: [], invalid: 0, ocrCursor: lastOcr };
  } finally {
    signal.removeEventListener('abort', abort);
    await task.destroy();
  }
}

export async function readDiaryArchive(
  storage: ObjectStorage, archive: DiaryArchive, signal: AbortSignal, ocr?: DiaryOcr, previous?: DiaryExtraction,
): Promise<DiaryExtraction> {
  const directory = await mkdtemp(join(tmpdir(), 'licitacoes-diario-'));
  try {
    const file = join(directory, `original.${archive.format}`);
    const bytes = await downloadOriginal(storage, archive, file, signal);
    return archive.format === 'zip' ? await extractDomScDiary(await readFile(file), bytes)
      : await extractDiaryPdf(file, archive, bytes, directory, signal, ocr, previous);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
