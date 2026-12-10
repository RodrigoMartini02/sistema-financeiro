import { useMutation } from '@tanstack/react-query';
import { Download, FileText } from 'lucide-react';
import { Button } from '@ui/components/button';
import { fetchTenderDownload } from '../services/tendersApi';
import { TendersApiError } from '../services/tendersApiError';
import type { TenderDocument } from '../types';
import { formatIsoDate } from '../utils/dates';

export function OfficialPortalLink({ href }: { href: string | null | undefined }) {
  if (!href || !/^https?:\/\//i.test(href)) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="text-xs font-semibold text-brand-700 underline underline-offset-2 dark:text-brand-300">
      Consultar no portal oficial
    </a>
  );
}

function DownloadButton({ path, title }: { path: string; title: string }) {
  const download = useMutation({
    mutationFn: async () => {
      const { blob, filename } = await fetchTenderDownload(path);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
  });

  return (
    <div className="grid shrink-0 justify-items-end gap-1">
      <Button type="button" variant="secondary" size="sm" aria-label={`Baixar ${title}`}
        disabled={download.isPending} icon={<Download size={14} aria-hidden="true" />} onClick={() => download.mutate()}>
        {download.isPending ? 'Baixando…' : 'Baixar'}
      </Button>
      {download.isError && (
        <p role="alert" className="max-w-36 text-right text-xs text-red-700 dark:text-red-300">
          {download.error instanceof TendersApiError ? download.error.message : 'Não foi possível concluir o download.'}
        </p>
      )}
    </div>
  );
}

export function TenderDocumentList({ files, path, portalUrl, directLinks = false }: {
  files: (TenderDocument & { url?: string })[];
  path: string;
  portalUrl?: string | null;
  directLinks?: boolean;
}) {
  if (!files.length) {
    return (
      <div className="grid gap-1 text-sm text-slate-600 dark:text-slate-300">
        <p>Nenhum arquivo disponível para download.</p>
        <OfficialPortalLink href={portalUrl} />
      </div>
    );
  }
  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
      {files.map((file) => {
        const title = file.title ?? file.typeName ?? `Documento ${file.sequence}`;
        const details = [file.typeName !== title ? file.typeName : null, file.publishedAt ? formatIsoDate(file.publishedAt) : null].filter(Boolean);
        const directUrl = directLinks && file.downloadId && file.url?.startsWith('https://') ? file.url : undefined;
        return (
          <li key={file.downloadId ?? file.sequence} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <FileText size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {directUrl ? (
                    <a href={directUrl} target="_blank" rel="noopener noreferrer"
                      className="text-brand-700 underline underline-offset-2 dark:text-brand-300">
                      {title}
                    </a>
                  ) : title}
                </p>
                {details.length > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">{details.join(' · ')}</p>}
              </div>
            </div>
            {file.downloadId
              ? <DownloadButton path={`${path}/${file.downloadId}/download`} title={title} />
              : <div className="grid gap-1 text-right text-xs text-slate-500">
                  <span>Download indisponível</span>
                  <OfficialPortalLink href={portalUrl} />
                </div>}
          </li>
        );
      })}
    </ul>
  );
}
