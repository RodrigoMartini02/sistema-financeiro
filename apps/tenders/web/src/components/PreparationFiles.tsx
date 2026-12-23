import { useState } from 'react';
import { Dialog } from '@ui/components/dialog';
import { Button } from '@ui/components/button';
import type { PreparationView } from '../../../api/src/services/preparations';
import { AttachmentPreviewDialog } from './AttachmentPreviewDialog';
import { vaultDocumentFilePath } from '../services/vaultService';
import { fetchTenderDownload } from '../services/tendersApi';

export async function downloadPreparationFile(path: string) {
  const { blob, filename } = await fetchTenderDownload(path);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Escolhe os arquivos do acervo que atendem uma exigência: só os do tipo vinculado (e da pessoa, quando houver). */
export function PreparationFiles({
  data,
  close,
  save,
  row,
  busy,
  error,
}: {
  data: PreparationView;
  close: () => void;
  save: (ids: number[]) => void;
  row: PreparationView['rows'][number];
  busy: boolean;
  error?: string;
}) {
  const [preview, view] = useState<number>();
  const [problem, setProblem] = useState('');
  const files = data.files.filter(
    (f) => (!row.item.type || row.item.type === f.type) && (!row.item.personId || row.item.personId === f.personId),
  );
  const [selection, select] = useState(row.ids);
  const selected = files.filter((f) => selection.includes(f.id));
  return (
    <Dialog portal open centered title="Selecionar documentos" size="lg" onClose={close}>
      <div className="grid gap-3 text-sm">
        <p>{row.item.label}</p>
        {!files.length && <p>Nenhum arquivo disponível.</p>}
        {files.map((f) => {
          const unavailable = !f.current || !!f.supersededAt || f.outdated;
          return (
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 dark:border-slate-700"
              key={f.id}
            >
              <label className="flex min-w-0 items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!!unavailable && !selection.includes(f.id)}
                  checked={selection.includes(f.id)}
                  onChange={(e) =>
                    select(e.target.checked ? [...selection, f.id] : selection.filter((id) => id !== f.id))
                  }
                />
                <span className="break-all">
                  {f.fileName}
                  <small className="block">
                    {[
                      f.description,
                      f.issuedOn,
                      f.validUntil && 'Validade ' + f.validUntil,
                      unavailable && 'Revisão necessária',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
              </label>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => view(f.id)}>
                  Visualizar
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void downloadPreparationFile(vaultDocumentFilePath(f.id)).catch((e) => setProblem(e.message))
                  }
                >
                  Baixar
                </Button>
              </div>
            </div>
          );
        })}
        {(error || problem) && <p role="alert">{problem || error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button disabled={busy} onClick={() => save(selected.map((f) => f.id))}>
            {selected.length ? 'Vincular seleção' : 'Desvincular'} ({selected.length})
          </Button>
        </div>
        {preview && (
          <AttachmentPreviewDialog
            path={vaultDocumentFilePath(preview)}
            title="Conferência do arquivo"
            onClose={() => view(undefined)}
          />
        )}
      </div>
    </Dialog>
  );
}
