import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { commercialKey, commercialGet } from '../../services/commercial';
import { formatIsoDate } from '../../utils/dates';
import { card, muted, row, control, Feedback, Search, useSearch, Pager, listRow, link, primary } from './Kit';
import { currency } from './Pricing';
import type { DisplayStatus, QuoteSummary } from '../../../../api/src/services/commercialQuote';
export type {
  QuoteDetail,
  QuoteSummary,
  QuoteInput,
  QuoteLine,
  QuotePrices,
  QuoteStatus,
} from '../../../../api/src/services/commercialQuote';

export const statusNames: Record<DisplayStatus, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  negotiation: 'Em negociação',
  approved: 'Aprovado',
  rejected: 'Recusado',
  expired: 'Vencido',
};
export const reference = (item: Pick<QuoteSummary, 'number' | 'year' | 'revision'>) =>
  item.number + '/' + item.year + ' · r' + item.revision;

export function QuoteList({
  account,
  customerId,
  archived,
}: {
  account: number;
  customerId?: string;
  archived?: boolean;
}) {
  const search = useSearch();
  const [status, setStatus] = useState('');
  const params = new URLSearchParams({ q: search.q, page: String(search.page) });
  if (status) params.set('status', status);
  if (customerId) params.set('customerId', customerId);
  const quotes = useQuery({
    queryKey: [...commercialKey(account), 'quotes', params.toString()],
    queryFn: ({ signal }) => commercialGet<QuoteSummary[]>('quotes?' + params, signal),
  });
  return (
    <section className={card}>
      {customerId && (
        <div className={row + ' justify-between'}>
          <h2 className="font-semibold">Orçamentos do cliente</h2>
          {!archived && (
            <Link className={primary} to={'/orcamentos?novo=1&cliente=' + customerId}>
              Novo orçamento
            </Link>
          )}
        </div>
      )}
      <div className={row}>
        <div className="min-w-0 flex-1 basis-64">
          <Search state={search} label="Número, título ou cliente" />
        </div>
        <select
          className={control + ' sm:max-w-52'}
          aria-label="Situação do orçamento"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            search.setPage(0);
          }}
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
        error={quotes.error}
        pending={quotes.isLoading}
        empty={quotes.data?.length === 0 ? 'Nenhum orçamento encontrado.' : undefined}
      />
      {quotes.data?.slice(0, 20).map((item) => (
        <Link
          to={'/orcamentos?id=' + item.id}
          aria-label={reference(item) + ' · ' + item.title}
          className={
            listRow + ' rounded-lg hover:bg-slate-50 focus-visible:outline-brand-600 dark:hover:bg-slate-700/50'
          }
          key={item.id}
        >
          <div className="min-w-0 flex-1 basis-56 break-words">
            <span className={link}>
              {reference(item)} · {item.title}
            </span>
            <p>{item.customerName}</p>
          </div>
          <div>
            <strong>{statusNames[item.status]}</strong>
            <p className={muted}>Válido até {formatIsoDate(item.expires)}</p>
          </div>
          <strong className="tabular-nums sm:min-w-36 sm:text-right">{currency(item.total)}</strong>
        </Link>
      ))}
      <Pager state={search} more={(quotes.data?.length ?? 0) > 20} />
    </section>
  );
}
