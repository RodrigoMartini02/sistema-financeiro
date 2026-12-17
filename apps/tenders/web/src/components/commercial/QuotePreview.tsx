import { useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { useEditor } from '@tiptap/react';
import { useCompanyLogo } from '../../hooks/useCompanyProfile';
import { commercialData, commercialPost } from '../../services/commercial';
import { Overlay } from '../documents/Session';
import { extensions } from '../documents/extensions';
import { companyPaper, noPaper, readImage, imageKey } from '../documents/studio';
import { Pages, type PagesHandle } from '../documents/Pages';
import { capture } from '../documents/capture';
import { createPdf } from '../documents/print';
import '../documents/documents.css';
import { quoteDocument } from './quoteDocument';
import { reference, type QuoteDetail } from './QuoteList';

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
  const issue = useMutation({
    mutationFn: async () => {
      const images: Record<string, string> = {};
      for (const { image } of paper.pieces) {
        if (image)
          images[image] = await client.fetchQuery({
            queryKey: imageKey(account, image),
            queryFn: () => readImage(image),
            staleTime: 300000,
          });
      }
      const view = await pages.current!.prepare();
      const job = {
        writing,
        paper,
        context,
        images,
        draft: false,
        pages: capture(view.host, view.count, view.areas),
        areas: view.areas,
      };
      const { createWord } = await import('../documents/word');
      const [pdf, word] = await Promise.all([createPdf(job), createWord(job)]);
      const filename = 'Orcamento-' + record.number + '-' + record.year + '-r' + record.revision;
      async function upload(blob: Blob, extension: string) {
        if (blob.size > 10485760) throw Error('O arquivo ultrapassa 10 MB. Reduza as imagens do timbrado.');
        const name = filename + extension;
        return { name, data: await commercialData(new File([blob], name)) };
      }
      return commercialPost('quotes/' + record.id + '/issue', {
        change: record.change,
        revision: record.revision,
        pdf: await upload(pdf, '.pdf'),
        word: await upload(word, '.docx'),
      });
    },
    onSuccess: finished,
  });
  const error = issue.error || logo.error;
  return createPortal(
    <Overlay
      label="Prévia A4 do orçamento"
      close={() => {
        if (!issue.isPending) close();
      }}
    >
      <div className="ds-session max-sm:[&_.ds-status]:flex-wrap">
        <div className="ds-bar flex flex-wrap items-center gap-3">
          <button disabled={issue.isPending} onClick={close}>
            Voltar
          </button>
          <strong>Prévia A4 · {reference(record)}</strong>
          <button
            className="primary"
            disabled={!editor || issue.isPending || logo.isLoading || !!logo.error}
            onClick={() => issue.mutate()}
          >
            {issue.isPending ? 'Gerando arquivos…' : 'Emitir PDF e Word'}
          </button>
        </div>
        {error && (
          <div className="ds-alert" role="alert">
            {error.message}
          </div>
        )}
        {editor && (
          <div className="grid min-h-0 flex-1 grid-cols-1">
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
      </div>
    </Overlay>,
    document.body,
  );
}
