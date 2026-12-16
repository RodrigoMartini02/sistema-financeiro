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
  save: (ids: number[], category?: string) => void;
  row?: PreparationView['rows'][number];
  busy: boolean;
  error?: string;
}) {
  const [preview, view] = useState<number>();
  const [problem, setProblem] = useState('');
  const active = data.rows.filter(
    (r) =>
      !['Revisão necessária', 'Fora do prazo de emissão', 'Proposta desatualizada', 'Vencido'].includes(r.status) &&
      r.item.scope === 'current' &&
      !r.item.removed,
  );
  const [category, filter] = useState('');
  const files = row
    ? data.files.filter(
        (f) => (!row.item.type || row.item.type === f.type) && (!row.item.personId || row.item.personId === f.personId),
      )
    : data.files.filter((f) => active.some((r) => (!category || r.item.category === category) && r.ids.includes(f.id)));
  const [selection, select] = useState(
    row?.ids ?? active.filter((r) => r.status === 'Conferido').flatMap((r) => r.ids),
  );
  const selected = files.filter((f) => selection.includes(f.id));
  return (
    <Dialog portal open centered title={row ? 'Selecionar documentos' : 'Conferir pacote'} size="lg" onClose={close}>
      <div className="grid gap-3 text-sm">
        {row ? (
          <p>{row.item.label}</p>
        ) : (
          <select
            aria-label="Categoria do pacote"
            className="rounded-md border bg-transparent p-2 dark:bg-slate-800"
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">Todas as categorias</option>
            {[...new Set(active.map((r) => r.item.category))].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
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
          <Button
            disabled={busy || (!row && !selected.length)}
            onClick={() => save(selected.map((f) => f.id), category || undefined)}
          >
            {row ? (selected.length ? 'Vincular seleção' : 'Desvincular') : 'Baixar ZIP'} ({selected.length})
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
