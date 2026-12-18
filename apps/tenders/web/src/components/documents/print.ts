import type { PrintJob, ProposalPreviewJob } from './pdfDefinition';

export function createPdf(job: PrintJob | ProposalPreviewJob) {
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(fail, 45000);
    function done() {
      clearTimeout(timer);
      worker.terminate();
    }
    function fail() {
      done();
      reject(Error('Falha ao gerar o PDF. Confira o tamanho das imagens, tabelas e margens.'));
    }
    worker.onerror = fail;
    worker.onmessage = (event: MessageEvent<unknown>) => {
      done();
      if (event.data instanceof Blob) resolve(event.data);
      else fail();
    };
    worker.postMessage(job);
  });
}
export function download(blob: Blob, title: string, extension = 'pdf') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = title + '.' + extension;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
