import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { InfoBanner } from '@ui/components/InfoBanner';
import { fetchProposalNoticeItems } from '../services/noticesService';
import type { NoticeItem } from '../types';
import { LoadError, LoadingBlock } from './LoadStates';

export function ProposalNoticeItems({ noticeId, disabled, available, existing, onImport }: {
  noticeId: number;
  disabled: boolean;
  available: number;
  existing: string[];
  onImport: (items: NoticeItem[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<number[]>([]);
  const items = useQuery({
    queryKey: ['tenders', 'proposal-notice-items', noticeId],
    queryFn: ({ signal }) => fetchProposalNoticeItems(noticeId, signal),
    enabled: open,
  });
  const records = items.data?.records ?? [];
  const importable = records.filter((item) => checked.includes(item.number) && !existing.includes(String(item.number))).slice(0, available);
  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={disabled || available <= 0}
        onClick={() => { setChecked([]); setOpen(true); }}>Importar itens do edital</Button>
      <Dialog title="Itens do edital" open={open} onClose={() => setOpen(false)} size="md">
        <div className="grid gap-3 text-sm">
          {items.isPending && <LoadingBlock label="Buscando os itens publicados…" />}
          {items.isError && <LoadError message={items.error.message} onRetry={() => void items.refetch()} retrying={items.isFetching} />}
          {items.isSuccess && records.length === 0 && (
            <p className="text-slate-500">A fonte não disponibilizou itens estruturados. Você pode preenchê-los na grade.</p>
          )}
          {(items.data?.hasMore || items.data?.stale) && (
            <InfoBanner variant="warn">A lista pode estar parcial ou desatualizada. Confira os itens no edital.</InfoBanner>
          )}
          {records.length > 0 && <ul className="max-h-72 divide-y divide-slate-100 overflow-auto dark:divide-slate-700">
            {records.map((item) => {
              const present = existing.includes(String(item.number));
              const picked = checked.includes(item.number);
              return <li key={item.number}>
                <label className="flex items-start gap-2 py-2">
                  <input type="checkbox" checked={present || picked} disabled={present || (!picked && checked.length >= available)}
                    onChange={() => setChecked((current) => picked ? current.filter((value) => value !== item.number) : [...current, item.number])} />
                  <span className="min-w-0 break-words">
                    {item.number} · {item.description || 'Descrição indisponível'}
                    <span className="block text-xs text-slate-500">
                      {item.quantity === null ? 'Quantidade indisponível' : item.quantity.toLocaleString('pt-BR')} {item.unit}
                      {present ? ' · Já incluído' : ''}
                    </span>
                  </span>
                </label>
              </li>;
            })}
          </ul>}
          <div className="flex justify-end">
            <Button type="button" disabled={!importable.length || disabled} onClick={() => {
              onImport(importable);
              setOpen(false);
            }}>Importar selecionados</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
