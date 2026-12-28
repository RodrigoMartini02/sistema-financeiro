import { getDocument, GlobalWorkerOptions, OPS, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readDocumentDates, type DocumentDatesReading, type DocumentTextPage } from './documentDates';

// Leitura local do arquivo escolhido (task D): o texto do PDF pelo pdf.js; página sem texto, JPG ou PNG pelo OCR.

const MAX_IMAGE_SIDE = 2200;
const MAX_IMAGE_PIXELS = 32_000_000;
const MAX_PDF_TEXT_PAGES = 40;
const MAX_PDF_OCR_PAGES = 8;
const PARTIAL_READING_WARNING = 'A leitura foi parcial. Confira as datas no arquivo.';
const imageOperators = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintInlineImageXObjectGroup,
  OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat]);
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function imageCanvas(width: number, height: number) {
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
}

function limitPages(pages: number[], limit: number): number[] {
  if (pages.length <= limit) return pages;
  const front = Math.ceil(limit / 2);
  return [...pages.slice(0, front), ...pages.slice(-(limit - front))];
}

/** As datas lidas, com o aviso de leitura parcial quando nem todas as páginas foram lidas. */
function partial(dates: DocumentDatesReading): DocumentDatesReading {
  return { ...dates, warning: [PARTIAL_READING_WARNING, dates.warning].filter(Boolean).join(' ') };
}

async function ocrPages(pdf: PDFDocumentProxy | null, file: File, pages: number[], signal: AbortSignal) {
  const { recognizePages } = await import('./documentOcr');
  return recognizePages(pages, signal, async (pageNumber) => {
    signal.throwIfAborted();
    if (pdf) {
      const page = await pdf.getPage(pageNumber);
      const sizes = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: MAX_IMAGE_SIDE / Math.max(sizes.width, sizes.height) });
      const canvas = imageCanvas(viewport.width, viewport.height);
      const render = page.render({ canvas, viewport });
      const cancel = () => render.cancel();
      signal.addEventListener('abort', cancel, { once: true });
      try {
        await render.promise;
        return canvas;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    }
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) throw new Error('Imagem grande demais para leitura.');
      const canvas = imageCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Leitura da imagem indisponível.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally {
      bitmap.close();
    }
  });
}

/** A emissão e, no documento que vence (`expires`), o vencimento do arquivo (PDF, JPG ou PNG). */
export async function readDocumentFile(file: File, signal: AbortSignal, expires: boolean): Promise<DocumentDatesReading> {
  signal.throwIfAborted();
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    const pages = await ocrPages(null, file, [1], signal);
    const dates = readDocumentDates(pages, undefined, expires);
    return pages.length === 1 ? dates : partial(dates);
  }
  return withPdf(file, signal, pdf => readPdfDates(pdf, file, signal, expires));
}

async function withPdf<T>(file: File, signal: AbortSignal, read: (pdf: PDFDocumentProxy) => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const loading = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true });
  let disposal: Promise<void> | undefined;
  const dispose = () => { disposal ??= loading.destroy(); return disposal; };
  const cancel = () => { void dispose().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await read(await loading.promise);
  } finally {
    signal.removeEventListener('abort', cancel);
    if (signal.aborted) await dispose().catch(() => undefined);
    else await dispose();
  }
}

async function pageText(pdf: PDFDocumentProxy, page: number) {
  const content = await (await pdf.getPage(page)).getTextContent();
  return content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join(' ').trim();
}

/** O texto do contrato social para a leitura dos sócios. Páginas escaneadas sem texto usam o mesmo OCR. */
export async function readContractPages(file: File, signal: AbortSignal): Promise<DocumentTextPage[]> {
  if (file.size > 10 * 1024 * 1024) throw new Error('Escolha um contrato de até 10 MB.');
  if (/^image\/(jpeg|png)$/.test(file.type)) return ocrPages(null, file, [1], signal);
  return withPdf(file, signal, async pdf => {
    const pages: DocumentTextPage[] = [];
    const scanned: number[] = [];
    const numbers = limitPages(Array.from({ length: pdf.numPages }, (_, i) => i + 1), MAX_PDF_TEXT_PAGES);
    for (const page of numbers) {
      signal.throwIfAborted();
      const text = await pageText(pdf, page);
      if (text) pages.push({ page, text });
      if (text.length < 80) scanned.push(page);
    }
    if (scanned.length) {
      pages.push(...await ocrPages(pdf, file, limitPages(scanned, MAX_PDF_OCR_PAGES), signal));
    }
    return pages.sort((a, b) => a.page - b.page);
  });
}

async function readPdfDates(
  pdf: PDFDocumentProxy, file: File, signal: AbortSignal, expires: boolean,
): Promise<DocumentDatesReading> {
  const pages: DocumentTextPage[] = [];
  const pageNumbers = limitPages(Array.from({ length: pdf.numPages }, (_, index) => index + 1), MAX_PDF_TEXT_PAGES);
  const imagePages = new Set<number>();
  let incomplete = pageNumbers.length < pdf.numPages;
  for (const page of pageNumbers) {
    if (signal.aborted) return partial(readDocumentDates(pages, undefined, expires));
    try {
      const text = await pageText(pdf, page);
      if (!text) imagePages.add(page);
      if (text) pages.push({ page, text });
    } catch {
      incomplete = true;
      imagePages.add(page);
    }
  }
  const detected = readDocumentDates(pages, undefined, expires);
  if (!detected.issuedOn || (expires && !detected.validUntil)) {
    for (const page of pageNumbers) {
      if (signal.aborted) return partial(detected);
      if (imagePages.has(page)) continue;
      try {
        const operators = await (await pdf.getPage(page)).getOperatorList();
        if (operators.fnArray.some((operation) => imageOperators.has(operation))) imagePages.add(page);
      } catch {
        incomplete = true;
        imagePages.add(page);
      }
    }
  }
  if (imagePages.size === 0) return incomplete ? partial(detected) : detected;

  const candidates = limitPages(pageNumbers.filter((page) => imagePages.has(page)), MAX_PDF_OCR_PAGES);
  try {
    const recognized = await ocrPages(pdf, file, candidates, signal);
    const dates = readDocumentDates([...pages, ...recognized], undefined, expires);
    return incomplete || recognized.length < imagePages.size ? partial(dates) : dates;
  } catch {
    return partial(detected);
  }
}
