import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { commercialGet, commercialKey } from '../services/commercial';
import { formatIsoDateTime } from '../utils/dates';
import { currency } from '../components/commercial/Pricing';
import { LineValues, QuoteTotals, charges } from '../components/commercial/QuoteItems';
import { Workspace, Heading, Feedback, card, link, row, muted, DownloadFile } from '../components/commercial/Kit';
import { FilePreviewButton } from '../components/AttachmentPreviewDialog';
import { QuoteList, type QuoteDetail } from '../components/commercial/QuoteList';
import { QuotePdfDialog, reference } from '../components/commercial/QuotePdf';
import QuoteForm from '../components/commercial/QuoteForm';

export default function QuotesScreen() {
  const [params, go] = useSearchParams();
  const id = params.get('id');
  return (
    <Workspace>
      {(account) =>
        id ? (
          <SavedQuote key={params.toString()} account={account} id={id} revision={params.get('revisao')} />
        ) : params.has('novo') ? (
          <QuoteForm key={params.toString()} account={account} customerId={params.get('cliente') ?? ''} />
        ) : (
          <>
            <Heading title="Orçamentos">
              <Button onClick={() => go({ novo: '1' })}>Novo orçamento</Button>
            </Heading>
            <QuoteList account={account} />
          </>
        )
      }
    </Workspace>
  );
}

function SavedQuote({ id, revision, account }: { id: string; revision: string | null; account: number }) {
  const [preview, setPreview] = useState<QuoteDetail['history'][number]>();
  const quote = useQuery({
    queryKey: [...commercialKey(account), 'quotes', id, revision],
    queryFn: ({ signal }) =>
      commercialGet<QuoteDetail>(
        'quotes/' + encodeURIComponent(id) + (revision ? '?revision=' + encodeURIComponent(revision) : ''),
        signal,
      ),
    refetchOnWindowFocus: false,
  });
  const record = quote.data;
  if (!record || (!quote.isFetchedAfterMount && quote.isFetching))
    return (
      <>
        {quote.error && (
          <Link className={link} to="/orcamentos">
            Voltar à lista
          </Link>
        )}
        <Feedback pending={quote.isFetching} error={quote.error} />
      </>
    );
  const { input, materials, prices } = record.snapshot;
  const savedAt = new Map(
    record.events.filter((event) => event.action === 'issued').map((event) => [event.revision, event.at]),
  );
  const files = record.history.filter((entry) => entry.pdfId);
  return (
    <QuoteForm
      key={record.revision + '/' + record.change}
      account={account}
      previous={record}
      customerId={input.customerId}
    >
      <Feedback error={quote.error} />
      {!!materials.length && (
        <div className={row}>
          {materials.map((m) => (
            <DownloadFile key={m.id} id={m.file.id} name={m.name} />
          ))}
        </div>
      )}
      {!input.items && (
        <details className="space-y-3 text-sm">
          <summary className={link}>Itens da revisão</summary>
          <QuoteTotals prices={prices} months={input.months} />
          <section className={card}>
            {prices.items.map((item, i) => (
              <div key={i} className="space-y-2 border-t border-slate-200 py-3 dark:border-slate-700">
                <h3 className="break-words font-medium">
                  {item.number || i + 1}. {item.description}
                </h3>
                <p className={muted}>
                  {record.snapshot.template && item.billing === 'monthly' && item.quantity === '1'
                    ? input.months + ' meses'
                    : (item.quantity?.replace('.', ',') ?? '—') + ' ' + item.unit}
                  {' · '}
                  {charges[item.charge]}
                </p>
                <LineValues item={item} />
              </div>
            ))}
            {[
              ['Apresentação', input.presentation],
              ['Objeto', input.object],
              ['Pagamento', input.payment],
              ['Condições', input.conditions],
            ].map(
              ([name, value]) =>
                value && (
                  <div key={name}>
                    <h3 className="font-semibold">{name}</h3>
                    <p className="whitespace-pre-line break-words">{value}</p>
                  </div>
                ),
            )}
          </section>
        </details>
      )}
      {files.length > 0 && (
        <details className="text-sm">
          <summary className={link}>Histórico</summary>
          <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-700">
            {files.map((file) => (
              <li key={file.pdfId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5 tabular-nums">
                <span>{formatIsoDateTime(savedAt.get(file.revision) ?? file.date)}</span>
                <span className="ml-auto">{currency(file.total)}</span>
                <FilePreviewButton
                  compact
                  filename={'PDF do orçamento ' + reference(record, file.revision)}
                  onClick={() => setPreview(file)}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
      {preview && <QuotePdfDialog quote={record} file={preview} onClose={() => setPreview(undefined)} />}
    </QuoteForm>
  );
}
