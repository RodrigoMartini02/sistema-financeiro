import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCnpj } from '@ui/utils/brazilDocuments';
import { Button } from '@ui/components/button';
import { CustomerPicker } from '../components/CustomerPicker';
import { CustomerList } from '../components/CustomerList';
import { CustomerForm } from '../components/CustomerForm';
import { Workspace, Heading, card, row } from '../components/commercial/Kit';
import {
  customerKeys,
  getCustomer,
  getAssociation,
  associate,
  bidLabel,
  customerName,
  type Customer,
} from '../services/customers';

const errorText = 'text-sm text-red-600 dark:text-red-300';

export function CustomersScreen() {
  return <Workspace>{(account) => <Customers account={account} />}</Workspace>;
}
function Customers({ account }: { account: number }) {
  const [params, setParams] = useSearchParams();
  const id = params.get('id') ?? '';
  const clone = !id && !params.has('edital') ? params.get('clonar') : null;
  const detailId = clone || id;
  const creating = !!clone || params.has('novo');
  const notice = Number(params.get('edital'));
  const [message, setMessage] = useState('');
  const [picked, pick] = useState('');
  const client = useQueryClient();
  const keys = customerKeys(account);
  const detail = useQuery({
    queryKey: [...keys, 'detail', detailId],
    queryFn: ({ signal }) => getCustomer(detailId, signal),
    enabled: !!detailId,
  });
  const link = useQuery({
    queryKey: [...keys, 'link', notice],
    queryFn: ({ signal }) => getAssociation(notice, signal),
    enabled: !!notice,
  });
  function go(next: Record<string, string>, feedback = '') {
    setParams(next);
    pick('');
    setMessage(feedback);
    if (next.id || next.novo || next.clonar) window.scrollTo(0, 0);
  }
  function refresh() {
    void client.invalidateQueries({ queryKey: keys });
  }
  const bind = useMutation({
    mutationFn: async (target: string | null) => {
      if (!link.data) throw Error('Edital indisponível.');
      const customer = target ? await getCustomer(target) : null;
      const mismatch = !!customer && (!customer.cnpj || customer.cnpj !== link.data.notice.cnpj);
      if (
        mismatch &&
        !window.confirm(
          'CNPJ ausente ou diferente. Vincular este edital a ' +
            (customer && customerName(customer)) +
            ' mesmo assim?',
        )
      )
        return;
      if (!target && !window.confirm('Desvincular este edital da conta? O edital será preservado.')) return;
      if (
        target &&
        link.data.customer &&
        target !== link.data.customer.id &&
        !window.confirm('Substituir o vínculo atual deste edital?')
      )
        return;
      const result = await associate(notice, target, mismatch);
      refresh();
      go(
        result.customer ? { id: result.customer.id } : { edital: String(notice) },
        target ? 'Edital vinculado.' : 'Vínculo removido.',
      );
    },
  });
  function saved(customer: Customer) {
    client.setQueryData([...keys, 'detail', customer.id], customer);
    refresh();
    if (creating && notice) {
      go({ id: customer.id, edital: String(notice) }, 'Cadastro salvo.');
      bind.mutate(customer.id);
    } else go({ id: customer.id }, customer.archived ? 'Cliente arquivado.' : 'Cadastro salvo.');
  }
  const fail = bind.error || link.error || detail.error;
  const backLabel = notice ? 'Voltar ao vínculo' : 'Voltar à lista';
  return (
    <>
      {id || creating ? (
        <header className={row}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={backLabel}
            title={backLabel}
            onClick={() => go(notice ? { edital: String(notice) } : {})}
          >
            <ArrowLeft size={19} aria-hidden="true" />
          </Button>
          <h1 className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#087281] dark:text-[#66d8d6]">
            {clone ? 'Clonar cadastro' : creating ? 'Novo cliente' : 'Editar cliente'}
          </h1>
        </header>
      ) : (
        <Heading title="Clientes">
          {!notice && <Button onClick={() => go({ novo: '1' })}>Adicionar cliente</Button>}
        </Heading>
      )}
      {message && <p role="status">{message}</p>}
      {fail && (
        <p role="alert" className={errorText}>
          {fail.message}
        </p>
      )}
      {notice > 0 && link.data && (
        <section className={card}>
          <h2 className="font-semibold">
            {bidLabel(link.data.notice)} · {link.data.notice.agency}
          </h2>
          <p>{link.data.notice.cnpj ? formatCnpj(link.data.notice.cnpj) : 'CNPJ não informado'}</p>
          {!creating && (
            <>
              {link.data.customer ? (
                <div className={row}>
                  {link.data.manual ? 'Vínculo manual' : 'Identificado pelo CNPJ'}{' '}
                  <Link className="underline" to={'/clientes?id=' + link.data.customer.id}>
                    {customerName(link.data.customer)}
                  </Link>
                  <Button variant="secondary" disabled={bind.isPending} onClick={() => bind.mutate(null)}>
                    Desvincular
                  </Button>
                </div>
              ) : (
                <Button variant="secondary" onClick={() => go({ novo: '1', edital: String(notice) })}>
                  Cadastrar a partir do edital
                </Button>
              )}
              {link.data.ambiguous && (
                <p role="status">Há vários clientes com este CNPJ. Escolha o destinatário do edital.</p>
              )}
              <CustomerPicker
                account={account}
                id={picked}
                onChange={pick}
                label="Cliente para vínculo manual"
              />
              <div className={row}>
                <Button
                  variant="primary"
                  disabled={!picked || bind.isPending}
                  onClick={() => bind.mutate(picked)}
                >
                  Confirmar vínculo
                </Button>
                <Link
                  className="ui-button inline-flex items-center border"
                  data-button-variant="secondary"
                  to={'/editais/' + notice}
                >
                  Voltar ao edital
                </Link>
              </div>
            </>
          )}
        </section>
      )}
      {clone ? (
        detail.data ? (
          <CustomerForm key={'clone-' + clone} source={detail.data} account={account} saved={saved} />
        ) : (
          detail.isLoading && <p>Carregando ficha…</p>
        )
      ) : creating ? (
        (!notice || link.data) && (
          <CustomerForm key={'new' + notice} account={account} bid={link.data?.notice} saved={saved} />
        )
      ) : id ? (
        detail.data ? (
          <CustomerForm
            key={id + ':' + detail.data.revision}
            account={account}
            customer={detail.data}
            saved={saved}
          />
        ) : (
          detail.isLoading && <p>Carregando ficha…</p>
        )
      ) : (
        !notice && <CustomerList account={account} open={go} />
      )}
    </>
  );
}
