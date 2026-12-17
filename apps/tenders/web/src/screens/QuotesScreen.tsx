import { useState, lazy, Suspense } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { focusRow, linkRowProps } from '../components/listActions';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { commercialGet, commercialPost, commercialKey } from '../services/commercial';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';
import {
  Workspace,
  Heading,
  Feedback,
  card,
  primary,
  link,
  row,
  listRow,
  muted,
  DownloadFile,
} from '../components/commercial/Kit';
import {
  QuoteList,
  reference,
  statusNames,
  type QuoteStatus,
  type QuoteDetail,
} from '../components/commercial/QuoteList';
import { LineValues, QuoteTotals, charges } from '../components/commercial/QuoteItems';
import { currency } from '../components/commercial/Pricing';
import QuoteForm from '../components/commercial/QuoteForm';

const QuotePreview = lazy(() => import('../components/commercial/QuotePreview'));
export default function QuotesScreen() {
  const [params] = useSearchParams();
  const id = params.get('id');
  return (
    <Workspace>
      {(account) =>
        id ? (
          <Detail
            key={params.toString()}
            account={account}
            id={id}
            revision={params.get('revisao')}
            edit={params.has('editar')}
          />
        ) : params.has('novo') ? (
          <QuoteForm key={params.toString()} account={account} customerId={params.get('cliente') ?? ''} />
        ) : (
          <>
            <Heading title="Orçamentos" note="Acompanhe as propostas comerciais e suas revisões.">
              <Link to="/orcamentos?novo=1" className={primary}>
                Novo orçamento
              </Link>
            </Heading>
            <QuoteList account={account} />
          </>
        )
      }
    </Workspace>
  );
}
function Detail({
  id,
  revision,
  account,
  edit,
}: {
  id: string;
  revision: string | null;
  account: number;
  edit: boolean;
}) {
  const client = useQueryClient();
  const { state } = useLocation();
  const keys = [...commercialKey(account), 'quotes'];
  const [preview, show] = useState(false);
  const quote = useQuery({
    queryKey: [...keys, id, revision],
    queryFn: ({ signal }) =>
      commercialGet<QuoteDetail>(
        'quotes/' + encodeURIComponent(id) + (revision ? '?revision=' + encodeURIComponent(revision) : ''),
        signal,
      ),
    refetchOnWindowFocus: false,
  });
  const record = quote.data;
  const refresh = () => {
    show(false);
    return client.invalidateQueries({ queryKey: keys });
  };
  const status = useMutation({
    mutationFn: (status: QuoteStatus) =>
      commercialPost('quotes/' + record!.id + '/status', {
        status,
        change: record!.change,
        revision: record!.revision,
      }),
    onSuccess: refresh,
  });
  if (!record)
    return (
      <>
        <Link className={link} to="/orcamentos">
          Voltar à lista
        </Link>
        <Feedback pending={quote.isLoading} error={quote.error} />
      </>
    );
  const fromCustomer = state?.fromCustomer;
  const back =
    fromCustomer && [record.snapshot.input.customerId, record.snapshot.input.unitId].includes(fromCustomer)
      ? '/clientes?id=' + fromCustomer
      : '/orcamentos';
  const current = record.current === record.revision;
  if (edit && current)
    return <QuoteForm account={account} previous={record} customerId={record.snapshot.input.customerId} />;
  const { input, prices, values, materials, tableName } = record.snapshot;
  const canIssue = current && !record.pdfId && record.status !== 'expired' && record.total !== null;
  const canUpdate = current && record.pdfId && ['draft', 'sent', 'negotiation'].includes(record.status);
  const base = '/orcamentos?id=' + record.id;
  return (
    <>
      <Heading
        title={reference(record) + ' · ' + record.title}
        note={
          statusNames[record.status] +
          ' · ' +
          formatIsoDate(record.date) +
          ' · Válido até ' +
          formatIsoDate(record.expires)
        }
      >
        <Link className={link} to={back}>
          {back === '/orcamentos' ? 'Voltar à lista' : 'Voltar ao cliente'}
        </Link>
        {current && (
          <Link className={canIssue ? link : primary} state={state} to={base + '&editar=1'}>
            Nova revisão
          </Link>
        )}
      </Heading>
      <section className={card}>
        {back === '/clientes?id=' + input.customerId ? (
          <strong>{record.customerName}</strong>
        ) : (
          <Link className={link} to={'/clientes?id=' + input.customerId}>
            {record.customerName}
          </Link>
        )}
        <p>
          {[values['quote.unit'], values['customer.department'], values['customer.contact'], values['customer.role']]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p className={muted}>
          Responsável comercial · {input.salesperson} · {tableName} v{input.version}
        </p>
        {input.noticeId && (
          <Link className={link} to={'/editais/' + input.noticeId}>
            Ver edital
          </Link>
        )}
        <div className={row}>
          {canIssue && <Button onClick={() => show(true)}>Prévia A4 e emissão</Button>}
          {record.pdfId && <DownloadFile id={record.pdfId} name="Baixar PDF" />}
          {record.wordId && <DownloadFile id={record.wordId} name="Baixar Word" />}
          {materials.map((m) => (
            <DownloadFile key={m.id} id={m.file.id} name={m.name} />
          ))}
        </div>
        {canUpdate && (
          <>
            <p className={muted}>Registre a situação manualmente. Nenhuma mensagem será enviada.</p>
            <div className={row}>
              {(['sent', 'negotiation', 'approved', 'rejected'] as const)
                .filter((s) => s !== record.status)
                .map((s) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    key={s}
                    disabled={status.isPending}
                    onClick={() => {
                      if (
                        (s === 'approved' || s === 'rejected') &&
                        !window.confirm('Encerrar esta revisão como ' + statusNames[s].toLowerCase() + '?')
                      )
                        return;
                      status.mutate(s);
                    }}
                  >
                    {statusNames[s]}
                  </Button>
                ))}
            </div>
          </>
        )}
        <Feedback error={quote.error || status.error} />
      </section>
      <QuoteTotals prices={prices} months={input.months} />
      <section className={card}>
        <h2 className="font-semibold">Itens da revisão</h2>
        {prices.items.map((item, i) => (
          <div key={i} className="space-y-2 border-t border-slate-200 py-3 dark:border-slate-700">
            <h3 className="break-words font-medium">
              {i + 1}. {item.description}
            </h3>
            <p className={muted}>
              {item.components.map((c) => c.code).join(' + ')} · {item.quantity?.replace('.', ',') ?? '—'} {item.unit} ·{' '}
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
      <section className={card}>
        <h2 className="font-semibold">Histórico de revisões</h2>
        {record.history.map((h) => (
          <Link
            key={h.revision}
            className={listRow + ' ' + focusRow}
            {...linkRowProps}
            state={state}
            aria-current={record.revision === h.revision ? 'page' : undefined}
            to={base + '&revisao=' + h.revision}
          >
            <span className={link}>
              Revisão {h.revision} · {formatIsoDate(h.date)}
            </span>
            <span>
              {statusNames[h.status]} · {currency(h.total)}
            </span>
          </Link>
        ))}
        <h3 className="font-semibold">Alterações</h3>
        {record.events.map((event) => (
          <p className={muted} key={event.change}>
            {formatIsoDateTime(event.at)} · r{event.revision} ·{' '}
            {event.action === 'issued' ? 'PDF e Word emitidos' : statusNames[event.action]}
          </p>
        ))}
      </section>
      {preview && canIssue && (
        <Suspense fallback={<Feedback pending />}>
          <QuotePreview
            key={record.revision}
            account={account}
            record={record}
            close={() => show(false)}
            finished={refresh}
          />
        </Suspense>
      )}
    </>
  );
}
