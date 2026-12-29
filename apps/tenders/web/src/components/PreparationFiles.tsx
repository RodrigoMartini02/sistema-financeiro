import { useState } from 'react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Input } from '@ui/components/form';
import { normalizeSearchText } from '@ui/utils/text';
import { findDocumentType } from '../../../api/src/domains';
import type { DocumentTypeInfo, VaultPerson } from '../types';
import { fetchTenderDownload } from '../services/tendersApi';
import { FilePreviewButton } from './AttachmentPreviewDialog';
import { fileDetail, type RequirementFile, type RequirementRow } from './documents/requirementRows';

/** Com mais arquivos que isto, a janela ganha uma busca. */
const SEARCH_FROM = 8;

export async function downloadPreparationFile(path: string, signal?: AbortSignal, timeoutMs?: number) {
  const { blob, filename } = await fetchTenderDownload(path, signal, timeoutMs);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Escolhe que arquivos da empresa atendem a exigência: primeiro os do tipo dela, depois os outros. */
export function PreparationFiles({ row, files, types, people, busy, error, onPreview, onSave, onClose }: {
  row: RequirementRow;
  files: readonly RequirementFile[];
  types: readonly DocumentTypeInfo[] | undefined;
  people: readonly VaultPerson[];
  busy: boolean;
  error?: string;
  onPreview: (file: RequirementFile) => void;
  /** Sem nenhum, volta a valer a escolha automática. */
  onSave: (ids: number[]) => void;
  onClose: () => void;
}) {
  const [selection, select] = useState<readonly number[]>(row.ids);
  const [search, setSearch] = useState('');
  const available = files.filter((file) => {
    const page = findDocumentType(types, file.type)?.page;
    return file.current && !file.supersededAt && page !== 'proposta' && page !== 'orcamento';
  });
  const typeOf = (file: RequirementFile) => findDocumentType(types, file.type);
  const personOf = (file: RequirementFile) => people.find(({ id }) => id === file.personId)?.name;
  const query = normalizeSearchText(search);
  const found = available.filter((file) =>
    normalizeSearchText([file.fileName, typeOf(file)?.name, personOf(file)].filter(Boolean).join(' ')).includes(query));
  const ofType = found.filter((file) => file.type === row.item.type);
  const groups = [
    { title: findDocumentType(types, row.item.type)?.name ?? '', files: ofType },
    { title: ofType.length ? 'Outros arquivos da empresa' : 'Arquivos da empresa', files: found.filter((file) => !ofType.includes(file)) },
  ].filter((group) => group.files.length);
  const chosen = available.filter(({ id }) => selection.includes(id)).map(({ id }) => id);

  return (
    <Dialog portal open centered size="lg" scrollBody={false} title="Escolher arquivo" description={row.item.label} onClose={onClose}>
      <div className="tenders-controls scrollbar-thin grid min-h-0 content-start gap-3 overflow-y-auto px-[var(--dialog-px)] py-3 text-sm">
        {available.length > SEARCH_FROM && <Input type="search" aria-label="Buscar arquivo" placeholder="Buscar arquivo" value={search}
          onChange={(event) => setSearch(event.target.value)} />}
        {!available.length && <p>A empresa ainda não tem arquivos. Feche e use Anexar na exigência.</p>}
        {available.length > 0 && !found.length && <p role="status">Nenhum arquivo com esse nome.</p>}
        {groups.map((group) => (
          <fieldset key={group.title} className="grid min-w-0 gap-1">
            <legend className="mb-1 text-xs font-semibold text-slate-600 dark:text-slate-300">{group.title}</legend>
            {group.files.map((file) => (
              <div key={file.id} className="flex items-center justify-between gap-2 border-t border-slate-100 py-1.5 dark:border-slate-700">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <input type="checkbox" className="size-4 shrink-0 accent-brand-600" checked={selection.includes(file.id)}
                    onChange={(event) => select(event.target.checked ? [...selection, file.id] : selection.filter((id) => id !== file.id))} />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {file.fileName}
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {[file.type !== row.item.type && typeOf(file)?.name, personOf(file), fileDetail(file, typeOf(file))].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </label>
                <FilePreviewButton filename={file.fileName} compact onClick={() => onPreview(file)} />
              </div>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-[var(--dialog-px)] py-3 dark:border-slate-700">
        {error && <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">{error}</p>}
        {row.item.files.length > 0 && <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={() => onSave([])}>
          Voltar à escolha automática
        </Button>}
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="button" disabled={busy || !chosen.length} onClick={() => onSave(chosen)}>
          {busy ? 'Salvando…' : chosen.length > 1 ? `Usar estes ${chosen.length} arquivos` : 'Usar este arquivo'}
        </Button>
      </div>
    </Dialog>
  );
}
