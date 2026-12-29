import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Select } from '@ui/components/form';
import { DOWNLOAD_SUBJECTS, DOWNLOAD_SUBJECT_NAMES, type DownloadSubject } from '../../../../api/src/domains';
import { TendersApiError } from '../../services/tendersApiError';
import type { DocumentTypeInfo } from '../../types';
import { downloadPreparationFile } from '../PreparationFiles';
import { SIGNALS } from './RequirementsTable';
import { downloadSummary, type RequirementFile, type RequirementRow } from './requirementRows';

/** O servidor junta todos os arquivos; é o mesmo limite dele. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

const fileCount = (count: number) => (count === 1 ? '1 arquivo' : count + ' arquivos');
const megabytes = (bytes: number) => Math.max(0.1, bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';

function RowList({ signal, title, rows }: { signal: RequirementRow['signal']; title: string; rows: readonly RequirementRow[] }) {
  if (!rows.length) return null;
  const { icon: Icon, tone } = SIGNALS[signal];
  return (
    <section>
      <h3 className="flex items-center gap-1.5 font-semibold"><Icon size={16} className={tone} aria-hidden="true" />{title} ({rows.length})</h3>
      <ul className="mt-1 divide-y divide-slate-100 dark:divide-slate-700">
        {rows.map(({ item, reasons }) => (
          <li key={item.id} className="py-1.5 [overflow-wrap:anywhere]">
            {[item.reference, item.label].filter(Boolean).join(' · ')}
            {reasons.length > 0 && <span className="block text-xs text-slate-600 dark:text-slate-300">{reasons.join(' · ')}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Baixar documentos": um ZIP numerado na ordem do edital. Diz o que falta e o que conferir, mas quem decide baixar é a pessoa. */
export function DownloadDialog({ noticeId, rows, files, types, onClose }: {
  noticeId: number;
  rows: readonly RequirementRow[];
  files: readonly RequirementFile[];
  types: readonly DocumentTypeInfo[] | undefined;
  onClose: () => void;
}) {
  const [subject, setSubject] = useState<DownloadSubject>('tudo');
  const request = useRef<AbortController | null>(null);
  // Fechar a janela cancela o download.
  useEffect(() => () => request.current?.abort(), []);
  const download = useMutation({
    mutationFn: () => {
      request.current = new AbortController();
      return downloadPreparationFile(`/preparations/${noticeId}/download?conteudo=${subject}`, request.current.signal, DOWNLOAD_TIMEOUT_MS);
    },
    onSuccess: onClose,
  });
  const summaries = DOWNLOAD_SUBJECTS.map((name) => ({ name, ...downloadSummary(name, rows, files, types) }));
  const { count, bytes, missing, check, unreviewed } = summaries.find(({ name }) => name === subject)!;

  return (
    <Dialog portal open centered size="card" scrollBody={false} title="Baixar documentos" onClose={onClose}>
      <div className="tenders-controls scrollbar-thin grid min-h-0 content-start gap-3.5 overflow-y-auto px-[var(--dialog-px)] py-3 text-sm">
        <Field label="O que baixar">
          <Select aria-label="O que baixar" value={subject} disabled={download.isPending} data-dialog-autofocus onChange={(event) => {
            setSubject(event.target.value as DownloadSubject);
            download.reset();
          }}>
            {summaries.map((option) => <option key={option.name} value={option.name} disabled={!option.count && option.name !== 'tudo'}>
              {DOWNLOAD_SUBJECT_NAMES[option.name]} ({option.count ? fileCount(option.count) : 'nenhum arquivo'})
            </option>)}
          </Select>
        </Field>
        <p>
          {count ? `Um ZIP com ${fileCount(count)} (${megabytes(bytes)}), com os nomes na ordem do edital. ` : 'Ainda não há arquivo para baixar. '}
          A proposta não entra, para o preço não ir junto.
        </p>
        <RowList signal="missing" title="Falta" rows={missing} />
        <RowList signal="check" title="Para conferir" rows={check} />
        {unreviewed > 0 && <p>
          {unreviewed === 1 ? '1 exigência está em ordem, mas você ainda não marcou como conferida.'
            : unreviewed + ' exigências estão em ordem, mas você ainda não marcou como conferidas.'}
        </p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-[var(--dialog-px)] py-3 dark:border-slate-700">
        {download.error && <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">
          {download.error instanceof TendersApiError ? download.error.message : 'O download foi interrompido. Tente de novo ou baixe por assunto.'}
        </p>}
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="button" icon={<Download size={16} aria-hidden="true" />} disabled={!count || download.isPending} onClick={() => download.mutate()}>
          {download.isPending ? 'Preparando o ZIP…' : missing.length || check.length || unreviewed ? 'Baixar assim mesmo' : 'Baixar'}
        </Button>
      </div>
    </Dialog>
  );
}
