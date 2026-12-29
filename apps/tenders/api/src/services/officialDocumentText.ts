import { dirname } from 'node:path';
import { openArchive, type Archive } from './archiveReader';
import { officeKind, readOfficeText } from './officeText';
import { fileFormat } from './officialDocuments';

/** O texto de um arquivo oficial, por página. */
export interface DocumentText {
  format: 'pdf' | 'word' | 'plain';
  pages: string[];
  /** Total de páginas do arquivo, inclusive as que passaram do limite de leitura. */
  count: number;
  truncated: boolean;
}

async function readPdf(bytes: Buffer, limits: { pages: number; characters: number }, signal: AbortSignal): Promise<DocumentText> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  signal.throwIfAborted();
  const pdfAssets = dirname(require.resolve('pdfjs-dist/package.json')).replaceAll('\\', '/');
  const task = getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, useWasm: false, disableFontFace: true,
    standardFontDataUrl: pdfAssets + '/standard_fonts/',
    cMapUrl: pdfAssets + '/cmaps/', cMapPacked: true,
  });
  const abort = () => void task.destroy().catch(() => undefined);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const pdf = await task.promise;
    const count = pdf.numPages;
    const pages: string[] = [];
    let characters = 0;
    for (let index = 1; index <= Math.min(count, limits.pages) && characters < limits.characters; index++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      const text = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim();
      page.cleanup();
      pages.push(text);
      characters += text.length;
    }
    return { format: 'pdf', count, pages, truncated: count > pages.length };
  } finally {
    signal.removeEventListener('abort', abort);
    await task.destroy();
  }
}

/** Um pacote ZIP com os arquivos do edital. Word, Excel e ODT também são ZIP por dentro, mas valem como um arquivo só. */
export async function openNoticePackage(bytes: Buffer): Promise<Archive | null> {
  const archive = await openArchive(bytes);
  const single = archive.names.includes('[Content_Types].xml') || archive.names.includes('mimetype');
  return single ? null : archive;
}

/** Lê PDF, Word (DOCX), ODT, TXT e CSV. Nulo quando o formato não é lido. */
export async function readDocumentText(
  bytes: Buffer, contentType: string, limits: { pages: number; characters: number }, signal: AbortSignal,
): Promise<DocumentText | null> {
  const { extension } = fileFormat(bytes.subarray(0, 512), contentType);
  if (extension === 'pdf') return readPdf(bytes, limits, signal);
  if (extension === 'txt' || extension === 'csv') {
    return { format: 'plain', pages: [bytes.toString('utf8')], count: 1, truncated: false };
  }
  if (extension !== 'zip') return null;
  const archive = await openArchive(bytes);
  const kind = officeKind(archive.names);
  const text = kind && await readOfficeText(archive, kind);
  return text ? { format: 'word', pages: [text], count: 1, truncated: false } : null;
}
