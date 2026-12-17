import { useEffect, useState } from 'react';
import { focusRow, rowActionProps } from '../listActions';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePreviewButton } from '../AttachmentPreviewDialog';
import { QuotePdfDialog, reference } from './QuotePdf';
import { commercialKey, commercialGet } from '../../services/commercial';
import { formatIsoDate } from '../../utils/dates';
import { card, muted, row, control, Feedback, Search, useSearch, Pager } from './Kit';
import { currency } from './Pricing';
import type { DisplayStatus, QuoteSummary } from '../../../../api/src/services/commercialQuote';
export type { QuoteDetail, QuoteInput, QuotePrices } from '../../../../api/src/services/commercialQuote';

const statusNames: Record<DisplayStatus, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  negotiation: 'Em negociação',
  approved: 'Aprovado',
  rejected: 'Recusado',
  expired: 'Vencido',
};

type Position = { view: string; id: string; scroll: number };

export function QuoteList({ account }: { account: number }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const memory = ['quote-position', account];
  const [saved, setSaved] = useState(() => client.getQueryData<Position>(memory));
  const search = useSearch(account + ':quotes:all');
  const { status, setStatus } = search;
  const params = new URLSearchParams({ q: search.q, page: String(search.page) });
  if (status) params.set('status', status);

  const view = params.toString();
  const quotes = useQuery({
    queryKey: [...commercialKey(account), 'quotes', view],
    queryFn: ({ signal }) => commercialGet<QuoteSummary[]>('quotes?' + view, signal),
    refetchOnWindowFocus: true,
  });
  const preview = useMutation({
    mutationFn: async (id: string) => {
      // Outra aba pode ter salvo uma nova revisão desde a abertura da lista.
      const { data } = await quotes.refetch({ throwOnError: true });
      const current = data?.find((quote) => quote.id === id);
      if (!current?.pdfId) throw Error('A revisão atual ainda não tem PDF emitido.');
      return current;
    },
  });
  useEffect(() => {
    if (!saved || saved.view !== view || !quotes.data) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, saved.scroll);
      document.getElementById('quote-' + saved.id)?.focus({ preventScroll: true });
      client.removeQueries({ queryKey: ['quote-position', account], exact: true });
      setSaved(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [account, client, quotes.data, saved, view]);

  function open(id: string) {
    client.setQueryData<Position>(memory, { view, id, scroll: window.scrollY });
    navigate('/orcamentos?id=' + id);
    window.scrollTo(0, 0);
  }
  return (
    <section className={card}>
      <div className={row}>
        <div className="min-w-0 flex-1 basis-64">
          <Search state={search} label="Buscar orçamento" placeholder="Número, título ou cliente" />
        </div>
        <select
          className={control + ' sm:max-w-52'}
          aria-label="Situação do orçamento"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Todas as situações</option>
          {Object.entries(statusNames).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <Feedback
        error={quotes.error || preview.error}
        pending={quotes.isLoading}
        empty={quotes.data?.length === 0 ? 'Nenhum orçamento encontrado.' : undefined}
      />
      {!!quotes.data?.length && (
        <table aria-label="Orçamentos" className="w-full table-fixed text-left text-sm">
          <thead className="text-xs text-slate-600 dark:text-slate-300">
            <tr>
              <th scope="col" className="hidden w-32 px-2 py-2 md:table-cell">
                Número
              </th>
              <th scope="col" className="px-2 py-2">
                Cliente
              </th>
              <th scope="col" className="hidden w-[21%] px-2 xl:table-cell">
                Título
              </th>
              <th scope="col" className="hidden w-28 px-2 lg:table-cell">
                Data
              </th>
              <th scope="col" className="hidden w-28 px-2 md:table-cell">
                Validade
              </th>
              <th scope="col" className="hidden w-32 px-2 md:table-cell">
                Situação
              </th>
              <th scope="col" className="w-32 px-2 text-right lg:w-40">
                Total
              </th>
              <th scope="col" className="w-16 text-center">
                PDF
              </th>
            </tr>
          </thead>
          <tbody>
            {quotes.data.slice(0, 20).map((item) => (
              <tr
                key={item.id}
                id={'quote-' + item.id}
                className={'border-t border-slate-200 dark:border-slate-700 ' + focusRow}
                {...rowActionProps<HTMLTableRowElement>(
                  'Abrir orçamento ' + reference(item) + ' de ' + item.customerName,
                  () => open(item.id),
                )}
              >
                <td className="hidden break-words px-2 tabular-nums md:table-cell">{reference(item)}</td>
                <td className="break-words px-2 py-3 font-medium">
                  {item.customerName}
                  <span className={'block font-normal xl:hidden ' + muted}>{item.title}</span>
                  <span className={'block font-normal md:hidden ' + muted}>
                    {reference(item)} · {statusNames[item.status]}
                  </span>
                  <span className={'block font-normal lg:hidden ' + muted}>
                    {formatIsoDate(item.date)}
                    <span className="md:hidden"> · Válido até {formatIsoDate(item.expires)}</span>
                  </span>
                </td>
                <td className="hidden break-words px-2 xl:table-cell">{item.title}</td>
                <td className="hidden px-2 tabular-nums lg:table-cell">{formatIsoDate(item.date)}</td>
                <td className="hidden px-2 tabular-nums md:table-cell">{formatIsoDate(item.expires)}</td>
                <td className="hidden px-2 md:table-cell">{statusNames[item.status]}</td>
                <td className="break-words px-2 text-right font-medium tabular-nums">{currency(item.total)}</td>
                <td className="py-1 text-center">
                  <span
                    className="inline-flex align-middle"
                    title={item.pdfId ? undefined : 'PDF ainda não emitido nesta revisão'}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <FilePreviewButton
                      compact
                      filename={'PDF do orçamento ' + reference(item)}
                      disabled={!item.pdfId}
                      onClick={() => {
                        if (!preview.isPending) preview.mutate(item.id);
                      }}
                    />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager state={search} more={(quotes.data?.length ?? 0) > 20} />
      {preview.data && <QuotePdfDialog quote={preview.data} onClose={() => preview.reset()} />}
    </section>
  );
}
