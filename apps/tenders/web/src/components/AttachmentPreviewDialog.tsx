import { lazy, Suspense, useEffect, useState } from 'react';
import { Download, Eye } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { fetchTenderDownload } from '../services/tendersApi';
import { LoadingBlock } from './LoadStates';
import { DocumentIconButton } from './DocumentIconButton';

const PdfAttachmentPreview = lazy(() => import('./PdfAttachmentPreview'));

type PreviewType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'video/mp4';

async function previewType(blob: Blob): Promise<PreviewType | null> {
  const header = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
  if (blob.type === 'video/mp4' && new TextDecoder().decode(header.subarray(4, 8)) === 'ftyp') return 'video/mp4';
  if (new TextDecoder().decode(header).includes('%PDF-')) return 'application/pdf';
  if ([0xff, 0xd8, 0xff].every((byte, index) => header[index] === byte)) return 'image/jpeg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => header[index] === byte)) return 'image/png';
  return null;
}

type Attachment = { blob: Blob; filename: string; type: PreviewType | null; url: string };

export function FilePreviewButton({ filename, onClick, disabled, compact }: {
  filename: string;
  onClick: () => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  if (compact) return <DocumentIconButton label="Pré-visualizar" ariaLabel={`Pré-visualizar ${filename}`} tone="preview"
    icon={Eye} disabled={disabled} onClick={onClick} />;
  return <Button type="button" variant="secondary" size="sm" disabled={disabled}
    aria-label={`Pré-visualizar ${filename}`} title="Pré-visualizar"
    icon={<Eye size={17} aria-hidden="true" />} onClick={onClick}>
    Pré-visualizar
  </Button>;
}

export function AttachmentPreviewDialog({ path, file, title, page, onClose }: ({ path: string; file?: never } | {
  path?: never; file: File;
}) & {
  title: string;
  /** A página em que o PDF abre; sem ela, a primeira. */
  page?: number;
  onClose: () => void;
}) {
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    setAttachment(null);
    setError(null);
    setImageError(false);
    const source = file ? Promise.resolve({ blob: file, filename: file.name }) : fetchTenderDownload(path, controller.signal);
    void source.then(async ({ blob, filename }) => {
      const type = await previewType(blob);
      if (controller.signal.aborted) return;
      const file = type ? blob.slice(0, blob.size, type) : blob;
      url = URL.createObjectURL(file);
      setAttachment({ blob: file, filename, type, url });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar o arquivo.');
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, file, attempt]);

  function download() {
    if (!attachment) return;
    const link = document.createElement('a');
    link.href = attachment.url;
    link.download = attachment.filename;
    document.body.append(link);
    link.click();
    link.remove();
  }

  return <Dialog portal open centered fullHeight size="xl" scrollBody={false} title={title} onClose={onClose}>
    <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-3 dark:bg-slate-900 sm:p-5">
      {error ? <div className="grid justify-items-center gap-3 py-6">
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => setAttempt((value) => value + 1)}>Tentar novamente</Button>
      </div> : !attachment ? <LoadingBlock label="Carregando arquivo…" />
        : attachment.type === 'application/pdf' ? <Suspense fallback={<LoadingBlock label="Abrindo PDF…" />}>
          <PdfAttachmentPreview blob={attachment.blob} page={page} />
        </Suspense> : attachment.type === 'video/mp4'
          ? <video controls preload="metadata" src={attachment.url} aria-label={attachment.filename} className="mx-auto max-h-full max-w-full" />
          : attachment.type ? (imageError
          ? <p role="alert" className="py-6 text-center text-sm text-red-700 dark:text-red-300">Não foi possível exibir a imagem.</p>
          : <img src={attachment.url} alt={attachment.filename} onError={() => setImageError(true)}
            className="mx-auto block max-w-full rounded-lg object-contain" />)
          : <p role="status" className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">
            Use Baixar para abrir este formato.
          </p>}
    </div>
    <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 px-[var(--dialog-px)] py-3 dark:border-slate-700">
      <Button type="button" variant="secondary" onClick={onClose}>Fechar</Button>
      <Button type="button" disabled={!attachment} icon={<Download size={16} aria-hidden="true" />} onClick={download}>Baixar</Button>
    </div>
  </Dialog>;
}
