import { lazy, Suspense, useState } from 'react';
import { Archive, ArrowLeft, Check, Download } from 'lucide-react';
import { useCreateVaultDocument } from '../../hooks/useVault';
import { getBrasiliaTodayIso } from '../../utils/dates';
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
  noticeId,
  final = false,
  issuedAt,
}: {
  blob: Blob;
  title: string;
  close: () => void;
  finish?: (data: string, blob: Blob) => Promise<void>;
  noticeId?: number | null;
  final?: boolean;
  issuedAt?: string;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const archive = useCreateVaultDocument();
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
      } else {
        await archive.mutateAsync({
          type: 'OUTRO_EMPRESA',
          issuedOn: issuedAt
            ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date(issuedAt))
            : getBrasiliaTodayIso(),
          description: ((noticeId ? 'Edital #' + noticeId + ' · ' : '') + title).slice(0, 120),
          file: { name: fileName, data },
        });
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
        {final && (
          <button disabled={busy || archive.isSuccess} onClick={() => void submit()}>
            <Archive size={16} />
            {archive.isSuccess ? 'Salvo no Cofre' : 'Guardar no Cofre'}
          </button>
        )}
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
      {!final && (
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
