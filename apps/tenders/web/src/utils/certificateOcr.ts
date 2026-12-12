import { createWorker, OEM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import portugueseModel from '@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz?url';

export async function recognizeCertificatePages(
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
    const results: { page: number; text: string }[] = [];
    for (const page of pages) {
      signal.throwIfAborted();
      const canvas = await Promise.race([render(page), interrupted]);
      try {
        const result = await Promise.race([worker.recognize(canvas), interrupted]);
        const text = result.data.confidence >= 75 ? result.data.text : '';
        results.push({ page, text });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return results;
  } finally {
    signal.removeEventListener('abort', cancel);
    // A criação do worker pode terminar após o cancelamento.
    void starting.then((worker) => worker.terminate()).catch(() => undefined);
  }
}
