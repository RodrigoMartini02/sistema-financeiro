import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download, Paperclip, X } from 'lucide-react';
import { Button } from '@ui/components/button';
import { AttachmentPreviewDialog, FilePreviewButton } from '../AttachmentPreviewDialog';
import { DocumentIconButton } from '../DocumentIconButton';
import { downloadCommercialFile, type Material } from '../../services/commercial';
import { fileSizeText } from '../../utils/vault';
import { Feedback, muted, row } from './Kit';

export type Attachment = Material | File;
type Props = { items: Attachment[]; change: (items: Attachment[]) => void };
const accept = '.pdf,.jpg,.jpeg,.png,.docx,.pptx,.mp4';
const mb = 1024 * 1024;

function validate(items: Attachment[], incoming: File[]) {
  if (items.length + incoming.length > 100) return 'O produto pode ter até 100 materiais.';
  const pending = items.filter((item): item is File => item instanceof File);
  for (const file of incoming) {
    const ext = file.name.match(/\.[^.]+$/)?.[0]?.toLowerCase() ?? '';
    if (!accept.split(',').includes(ext) || !file.size)
      return file.name + ' — arquivo vazio ou formato incompatível.';
    const limit = ext === '.mp4' ? 25 : 10;
    if (file.size > limit * mb) return file.name + ' — o limite é ' + limit + ' MB.';
    if (
      pending.some(
        (other) =>
          other.name === file.name && other.size === file.size && other.lastModified === file.lastModified,
      )
    )
      return file.name + ' já está na lista de envio.';
    pending.push(file);
  }
  if (pending.reduce((sum, file) => sum + file.size, 0) > 36 * mb) return 'Envie até 36 MB de arquivos por vez.';
}

function MaterialRow({ item, remove }: { item: Attachment; remove: () => void }) {
  const [preview, setPreview] = useState(false);
  const file = item instanceof File ? item : item.file;
  const download = useMutation({ mutationFn: (id: string) => downloadCommercialFile(id) });
  const title = file.name;
  return (
    <li className="border-t border-slate-200 py-1.5 dark:border-slate-700">
      <div className={row}>
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {title}
          {!(item instanceof File) && item.archived && <span className={muted}> · Arquivado</span>}
        </div>
        <span className={muted + ' tabular-nums'}>{fileSizeText(file.size)}</span>
        <div className="flex items-center">
          {/\.(pdf|jpe?g|png|mp4)$/i.test(title) && (
            <FilePreviewButton compact filename={title} onClick={() => setPreview(true)} />
          )}
          {!(item instanceof File) && (
            <DocumentIconButton
              label="Baixar"
              ariaLabel={'Baixar ' + title}
              tone="neutral"
              icon={Download}
              disabled={download.isPending}
              onClick={() => download.mutate(item.file.id)}
            />
          )}
          <DocumentIconButton
            label="Desvincular"
            tone="delete"
            icon={X}
            ariaLabel={'Desvincular ' + title}
            onClick={remove}
          />
        </div>
      </div>
      <Feedback error={download.error} />
      {preview && (
        <AttachmentPreviewDialog
          title={title}
          onClose={() => setPreview(false)}
          {...(item instanceof File ? { file: item } : { path: '/commercial/files/' + item.file.id + '/preview' })}
        />
      )}
    </li>
  );
}

export function ProductMaterials({ items, change }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  function update(next: Attachment[]) {
    setError(undefined);
    change(next);
  }
  return (
    <section aria-label="Materiais">
      <div className={row + ' justify-between'}>
        <h2 className="font-medium">Materiais</h2>
        <input
          type="file"
          ref={input}
          multiple
          hidden
          accept={accept}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (!files.length) return;
            const issue = validate(items, files);
            if (issue) setError(issue);
            else update([...items, ...files]);
          }}
        />
        <Button
          type="button"
          variant="secondary"
          icon={<Paperclip size={16} aria-hidden />}
          disabled={items.length >= 100}
          onClick={() => input.current?.click()}
        >
          Anexar
        </Button>
      </div>
      {error && (
        <p role="alert" className="break-words text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {items.length >= 100 && <p className={muted}>Limite de 100 materiais atingido.</p>}
      <ul className="mt-2">
        {items.map((item) => (
          <MaterialRow
            item={item}
            key={item instanceof File ? [item.name, item.size, item.lastModified].join(':') : item.id}
            remove={() => update(items.filter((other) => other !== item))}
          />
        ))}
      </ul>
    </section>
  );
}
