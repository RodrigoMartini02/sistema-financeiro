import { lazy, Suspense, useState } from 'react';
import { ArrowLeft, Check, Download } from 'lucide-react';
import { readFileAsDataUrl } from '../../utils/vault';
import { message } from './studio';
import { Overlay } from './Session';
import { download } from './print';

const PdfView = lazy(() => import('../PdfAttachmentPreview'));
export function Preview({
  blob,
  title,
  close,
  finish,
  final = false,
  draft = false,
}: {
  blob: Blob;
  title: string;
  close: () => void;
  finish?: (data: string, blob: Blob) => Promise<void>;
  final?: boolean;
  draft?: boolean;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const fileName =
    title
      .replace(/[\\/:*?"<>|]/g, ' ')
      .trim()
      .slice(0, 95) + '.pdf';
  async function submit() {
    setBusy(true);
    setError('');
    try {
      const data = await readFileAsDataUrl(new File([blob], fileName, { type: 'application/pdf' }));
      if (finish) {
        await finish(data, blob);
        download(blob, title);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Overlay
      label="Prévia do PDF"
      close={() => {
        if (!busy) close();
      }}
    >
      <header className="ds-bar">
        <button disabled={busy} onClick={close}>
          <ArrowLeft size={17} />
          Voltar
        </button>
        <strong style={{ flex: 1 }}>{title}</strong>

        {finish ? (
          <button disabled={busy} className="primary" onClick={() => void submit()}>
            <Check size={16} />
            {busy ? 'Finalizando…' : 'Finalizar e baixar PDF'}
          </button>
        ) : (
          <button className="primary" onClick={() => download(blob, title)}>
            <Download size={16} />
            Baixar PDF
          </button>
        )}
      </header>
      {error && (
        <div className="ds-alert" role="alert">
          {error}
        </div>
      )}
      {draft && (
        <p className="ds-alert">Rascunho com campos pendentes. Os dados de exemplo não serão usados na emissão.</p>
      )}
      {!final && !draft && (
        <p className="ds-hint">
          Confira o conteúdo, o timbre e os poderes de quem assina. A finalização preserva o PDF e não aplica assinatura
          digital.
        </p>
      )}
      <div className="ds-proof">
        <Suspense fallback="Abrindo PDF…">
          <PdfView blob={blob} />
        </Suspense>
      </div>
    </Overlay>
  );
}
