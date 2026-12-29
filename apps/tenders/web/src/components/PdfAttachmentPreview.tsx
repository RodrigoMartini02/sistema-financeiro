import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Button } from '@ui/components/button';
import { LoadingBlock } from './LoadStates';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function PdfAttachmentPreview({ blob, page = 1 }: { blob: Blob; page?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(page);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof getDocument> | undefined;
    void blob.arrayBuffer().then((data) => {
      if (!active) return;
      task = getDocument({ data, isEvalSupported: false, useSystemFonts: true });
      return task.promise;
    }).then((document) => {
      if (!active || !document) return;
      setPageNumber((current) => Math.min(Math.max(current, 1), document.numPages));
      setPdf(document);
    }).catch(() => {
      if (active) setError('Não foi possível ler este PDF. Você ainda pode baixá-lo.');
    });
    return () => {
      active = false;
      void task?.destroy().catch(() => undefined);
    };
  }, [blob]);

  useEffect(() => {
    const target = canvas.current;
    if (!pdf || !target) return;
    let active = true;
    let render: RenderTask | undefined;
    setReady(false);
    setError(null);
    void pdf.getPage(pageNumber).then((page) => {
      if (!active) return;
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / Math.max(size.width, size.height) });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = page.render({ canvas: target, viewport });
      return render.promise;
    }).then(() => { if (active) setReady(true); }).catch(() => {
      if (active) setError('Não foi possível exibir esta página.');
    });
    return () => {
      active = false;
      render?.cancel();
    };
  }, [pdf, pageNumber]);

  return <div className="grid justify-items-center gap-3">
    {pdf && pdf.numPages > 1 && <nav aria-label="Páginas do PDF" className="flex items-center gap-3">
      <Button type="button" variant="secondary" size="icon" aria-label="Página anterior" disabled={pageNumber <= 1}
        icon={<ChevronLeft size={17} aria-hidden="true" />} onClick={() => setPageNumber(pageNumber - 1)} />
      <span className="text-sm tabular-nums" aria-live="polite">Página {pageNumber} de {pdf.numPages}</span>
      <Button type="button" variant="secondary" size="icon" aria-label="Próxima página" disabled={pageNumber >= pdf.numPages}
        icon={<ChevronRight size={17} aria-hidden="true" />} onClick={() => setPageNumber(pageNumber + 1)} />
    </nav>}
    {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
      : !ready && <LoadingBlock label="Carregando página…" />}
    <canvas ref={canvas} aria-label={`Página ${pageNumber} do PDF`} role="img"
      className={ready && !error ? 'block h-auto w-full max-w-[760px] rounded bg-white shadow-sm' : 'hidden'} />
  </div>;
}
