import { useEffect, useRef, useMemo, useState } from 'react';
import { Button } from '@ui/components/button';
import { Download } from 'lucide-react';
import { Dialog } from '@ui/components/dialog';
import { LoadingBlock } from '../LoadStates';
import PdfAttachmentPreview from '../PdfAttachmentPreview';
import type { PrintJob } from '../documents/pdfDefinition';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { useEditor } from '@tiptap/react';
import { useCompanyLogo } from '../../hooks/useCompanyProfile';
import { commercialData, commercialPost } from '../../services/commercial';
import { extensions } from '../documents/extensions';
import { companyPaper, noPaper, readImage, imageKey, message } from '../documents/studio';
import { Pages, type PagesHandle } from '../documents/Pages';
import { capture } from '../documents/capture';
import { createPdf, download } from '../documents/print';
import '../documents/documents.css';
import { quoteDocument, quoteIssueProblem } from './quoteDocument';
import type { QuoteDetail } from './QuoteList';
import { reference } from './QuotePdf';

export default function QuotePreview({
  account,
  record,
  close,
  finished,
}: {
  account: number;
  record: QuoteDetail;
  close: () => void;
  finished: () => void;
}) {
  const pages = useRef<PagesHandle>(null);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  const client = useQueryClient();
  const { writing, context } = useMemo(() => quoteDocument(record), [record]);
  const logo = useCompanyLogo(account, writing.letterheadId === 'company');
  const paper = useMemo(
    () => record.snapshot.paper ?? (writing.letterheadId === 'company' ? companyPaper(!!logo.data?.url) : noPaper),
    [record, writing, logo.data?.url],
  );
  const editor = useEditor({
    extensions,
    content: writing.body,
    editable: false,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
  });
  const [output, setOutput] = useState<Blob>();
  const [failure, setFailure] = useState('');
  const pending = quoteIssueProblem(record);
  useEffect(() => {
    if (!editor || logo.isLoading || logo.error || output) return;
    let cancelled = false;
    async function renderPdf() {
      const images: Record<string, string> = {};
      const sources = new Set(paper.pieces.map((piece) => piece.image));
      function collect(node: typeof writing.body) {
        if (node.type === 'image' && typeof node.attrs?.src === 'string') sources.add(node.attrs.src);
        node.content?.forEach(collect);
      }
      collect(writing.body);
      for (const image of sources) {
        if (image)
          images[image] = await client.fetchQuery({
            queryKey: imageKey(account, image),
            queryFn: () => readImage(image),
            staleTime: 300000,
          });
      }
      await new Promise(requestAnimationFrame);
      if (cancelled || !pages.current) return;
      const view = await pages.current.prepare();
      if (cancelled) return;
      const job: PrintJob = {
        writing,
        paper,
        context,
        images,
        draft: !!pending,
        pages: capture(view.host, view.count, view.areas),
        areas: view.areas,
      };
      const pdf = await createPdf(job);
      if (!cancelled) setOutput(pdf);
    }
    void renderPdf().catch((error) => {
      if (!cancelled) setFailure(message(error));
    });
    return () => {
      cancelled = true;
    };
  }, [account, client, context, editor, logo.error, logo.isLoading, output, paper, pending, writing]);

  const filename = 'Orcamento-' + record.number + '-' + record.year + '-r' + record.revision;
  const issue = useMutation({
    mutationFn: async () => {
      if (!output || pending) throw Error('A prévia ainda não está pronta para emissão.');
      if (output.size > 10485760) throw Error('O arquivo ultrapassa 10 MB. Reduza as imagens do timbrado.');
      const name = filename + '.pdf';
      return commercialPost('quotes/' + record.id + '/issue', {
        change: record.change,
        revision: record.revision,
        pdf: { name, data: await commercialData(new File([output], name, { type: 'application/pdf' })) },
      });
    },
    onSuccess: finished,
  });
  const error = issue.error?.message || logo.error?.message || failure;
  return (
    <>
      <Dialog
        open
        portal
        centered
        fullHeight
        size="xl"
        scrollBody={false}
        title={'Prévia do PDF · ' + reference(record)}
        onClose={() => {
          if (!issue.isPending) close();
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-100 p-3 dark:bg-slate-900 sm:p-5">
          {output ? (
            <PdfAttachmentPreview blob={output} />
          ) : (
            !error && <LoadingBlock label="Gerando a prévia do PDF…" />
          )}
        </div>
        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 px-[var(--dialog-px)] py-3 dark:border-slate-700">
          {pending && (
            <p role="alert" className="mr-auto text-sm text-amber-800 dark:text-amber-300">
              {pending}
            </p>
          )}
          {error && (
            <p role="alert" className="mr-auto text-sm text-red-700 dark:text-red-300">
              {output ? error : 'Rascunho salvo. Não foi possível abrir a prévia. ' + error}
            </p>
          )}
          <Button
            type="button"
            variant="secondary"
            icon={<Download size={16} aria-hidden />}
            disabled={!output || !!pending || issue.isPending}
            onClick={() => output && download(output, filename)}
          >
            Baixar
          </Button>
          <Button type="button" disabled={!output || !!pending || issue.isPending} onClick={() => issue.mutate()}>
            {issue.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </footer>
      </Dialog>
      {/* A paginação precisa das medidas reais do editor antes de gerar o PDF. */}
      {editor && !output && !error && (
        <div
          aria-hidden="true"
          inert
          className="ds invisible fixed -left-[10000px] top-0 grid h-[1200px] w-[960px] grid-cols-1"
        >
          <Pages
            editor={editor}
            account={account}
            layout={writing.layout}
            paper={paper}
            context={context}
            status="Prévia"
            marks={false}
            handle={pages}
          />
        </div>
      )}
    </>
  );
}
