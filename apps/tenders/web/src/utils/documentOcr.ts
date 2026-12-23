import { createWorker, OEM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import portugueseModel from '@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz?url';
import type { DocumentTextPage } from './documentDates';

/** OCR em português das páginas desenhadas por `render`; só entra o texto com confiança de pelo menos 75. */
export async function recognizePages(
  pages: number[], signal: AbortSignal, render: (page: number) => Promise<HTMLCanvasElement>,
) {
  signal.throwIfAborted();
  const langPath = new URL('.', new URL(portugueseModel, window.location.href)).href;
  let rejectInterrupted: (reason?: unknown) => void = () => {};
  const interrupted = new Promise<never>((_, reject) => { rejectInterrupted = reject; });
  const cancel = () => rejectInterrupted(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  const starting = createWorker('por', OEM.LSTM_ONLY, {
    workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: 'none',
    errorHandler: rejectInterrupted,
  });
  try {
    const worker = await Promise.race([starting, interrupted]);
    const results: DocumentTextPage[] = [];
    for (const page of pages) {
      if (signal.aborted) break;
      let canvas: HTMLCanvasElement | undefined;
      try {
        canvas = await Promise.race([render(page), interrupted]);
        const result = await Promise.race([worker.recognize(canvas), interrupted]);
        if (result.data.confidence >= 75 && result.data.text.trim()) {
          results.push({ page, text: result.data.text, fromOcr: true });
        }
      } catch {
        if (signal.aborted) break;
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }
    return results;
  } finally {
    signal.removeEventListener('abort', cancel);
    // A criação do worker pode terminar após o cancelamento.
    void starting.then((worker) => worker.terminate()).catch(() => undefined);
  }
}
