import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readCertificateDates, type CertificateDates } from './certificateDates';

const MAX_PAGES = 3;
const MAX_IMAGE_SIDE = 2200;
const MAX_IMAGE_PIXELS = 32_000_000;
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function imageCanvas(width: number, height: number) {
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  return canvas;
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

export async function readCertificateFile(
  file: File, type: string, companyCnpj: string | null | undefined, signal: AbortSignal,
): Promise<CertificateDates> {
  signal.throwIfAborted();
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    return readCertificateDates(type, await ocrPages(null, file, [1], signal), companyCnpj);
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
    const pages: { page: number; text: string }[] = [];
    const imagePages: number[] = [];
    for (let page = 1; page <= Math.min(pdf.numPages, MAX_PAGES); page++) {
      signal.throwIfAborted();
      const content = await (await pdf.getPage(page)).getTextContent();
      const text = content.items.map((item) => 'str' in item ? item.str : '').join(' ');
      if (text.trim().length < 60) imagePages.push(page);
      else pages.push({ page, text });
    }
    const detected = readCertificateDates(type, pages, companyCnpj);
    if (imagePages.length === 0) return detected;
    return readCertificateDates(type, [...pages, ...await ocrPages(pdf, file, imagePages, signal)], companyCnpj);
  } finally {
    signal.removeEventListener('abort', cancel);
    await dispose();
  }
}
