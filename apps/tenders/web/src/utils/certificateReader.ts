import { getDocument, GlobalWorkerOptions, OPS, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readDocumentDates, type CertificateDates, type DocumentTextPage } from './certificateDates';

const MAX_IMAGE_SIDE = 2200;
const MAX_IMAGE_PIXELS = 32_000_000;
const MAX_PDF_TEXT_PAGES = 40;
const MAX_PDF_OCR_PAGES = 8;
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

function partialReading(dates: CertificateDates): CertificateDates {
  return {
    ...dates,
    validityNotInformed: undefined,
    noExplicitValidity: undefined,
    requiresConfirmation: true,
    warning: ['A leitura foi parcial. Confira as datas no arquivo.', dates.warning].filter(Boolean).join(' '),
  };
}

async function ocrPages(pdf: PDFDocumentProxy | null, file: File, pages: number[], signal: AbortSignal) {
  const { recognizeCertificatePages } = await import('./certificateOcr');
  return recognizeCertificatePages(pages, signal, async (pageNumber) => {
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

export async function readDocumentFile(
  file: File, type: string, companyCnpj: string | null | undefined, signal: AbortSignal,
): Promise<CertificateDates> {
  signal.throwIfAborted();
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    const pages = await ocrPages(null, file, [1], signal);
    const dates = readDocumentDates(type, pages, companyCnpj);
    return pages.length === 1 ? dates : partialReading(dates);
  }
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const loading = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true });
  let disposal: Promise<void> | undefined;
  const dispose = () => { disposal ??= loading.destroy(); return disposal; };
  const cancel = () => { void dispose().catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const pdf = await loading.promise;
    const pages: DocumentTextPage[] = [];
    const pageNumbers = limitPages(Array.from({ length: pdf.numPages }, (_, index) => index + 1), MAX_PDF_TEXT_PAGES);
    const imagePages = new Set<number>();
    let incomplete = pageNumbers.length < pdf.numPages;
    for (const page of pageNumbers) {
      if (signal.aborted) return partialReading(readDocumentDates(type, pages, companyCnpj));
      try {
        const content = await (await pdf.getPage(page)).getTextContent();
        const text = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join(' ').trim();
        if (!text) imagePages.add(page);
        if (text) pages.push({ page, text });
      } catch {
        incomplete = true;
        imagePages.add(page);
      }
    }
    const detected = readDocumentDates(type, pages, companyCnpj);
    if (!detected.issuedOn || !detected.validUntil) {
      for (const page of pageNumbers) {
        if (signal.aborted) return partialReading(detected);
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
    if (imagePages.size === 0) return incomplete ? partialReading(detected) : detected;

    const candidates = limitPages(pageNumbers.filter((page) => imagePages.has(page)), MAX_PDF_OCR_PAGES);
    try {
      const recognized = await ocrPages(pdf, file, candidates, signal);
      const dates = readDocumentDates(type, [...pages, ...recognized], companyCnpj);
      return incomplete || recognized.length < imagePages.size ? partialReading(dates) : dates;
    } catch {
      return partialReading(detected);
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    if (signal.aborted) await dispose().catch(() => undefined);
    else await dispose();
  }
}
