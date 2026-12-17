import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCnpj } from '@ui/utils/brazilDocuments';
import { Button } from '@ui/components/button';
import { CustomerPicker, customerControl } from '../components/CustomerPicker';
import { focusRow, linkRowProps } from '../components/listActions';
import {
  Workspace,
  Heading,
  Pager,
  Search,
  actionableRow,
  useSearch,
  card,
  grid,
  row,
  primary,
} from '../components/commercial/Kit';
import { QuoteList } from '../components/commercial/QuoteList';
import { fetchProposalNotices } from '../services/proposalDraftService';
import {
  customerKeys,
  findCustomers,
  getCustomer,
  lookupCustomer,
  saveCustomer,
  getAssociation,
  historyFor,
  associate,
  bidLabel,
  type Bid,
  type Customer,
  type CustomerInput,
} from '../services/customers';

const errorText = 'text-sm text-red-600 dark:text-red-300';
const fields = {
  tradeName: 'Nome fantasia',
  zipCode: 'CEP',
  street: 'Logradouro',
  number: 'Número',
  complement: 'Complemento',
  district: 'Bairro',
  city: 'Município',
  state: 'UF',
  phone: 'Telefone',
  email: 'E-mail',
  website: 'Site',
};
const personal = { name: 'Nome', role: 'Função', phone: 'Telefone', email: 'E-mail' };
function initial(bid?: Bid): CustomerInput {
  return {
    revision: 0,
    cnpj: bid?.cnpj ?? '',
    legalName: bid?.agency ?? '',
    parentId: null,
    archived: false,
    profile: {
      entityType: 'Prefeitura',
      tradeName: '',
      zipCode: '',
      street: '',
      number: '',
      complement: '',
      district: '',
      city: bid?.city ?? '',
      state: bid?.state ?? '',
      phone: '',
      email: '',
      website: '',
      departments: [],
      contacts: [],
    },
  };
}
export function CustomersScreen() {
  return <Workspace>{(account) => <Customers account={account} />}</Workspace>;
}
function Customers({ account }: { account: number }) {
  const [params, setParams] = useSearchParams();
  const id = params.get('id') ?? '';
  const creating = params.has('novo');
  const notice = Number(params.get('edital'));
  const filters = useSearch(account + ':customers');
  const { q: term, page, archived } = filters;
  const [message, setMessage] = useState('');
  const [picked, pick] = useState('');
  const client = useQueryClient();
  const keys = customerKeys(account);
  const list = useQuery({
    queryKey: [...keys, 'list', term, page, archived],
    queryFn: ({ signal }) => findCustomers(term, page, archived, signal),
    enabled: !id && !creating,
  });
  const detail = useQuery({
    queryKey: [...keys, 'detail', id],
    queryFn: ({ signal }) => getCustomer(id, signal),
    enabled: !!id,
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
  }
  function refresh() {
    void client.invalidateQueries({ queryKey: keys });
  }
  const bind = useMutation({
    mutationFn: async (target: string | null) => {
      if (!link.data) throw Error('Edital indisponível.');
      const customer = target ? await getCustomer(target) : null;
      const mismatch = !!customer && customer.cnpj !== link.data.notice.cnpj;
      if (
        mismatch &&
        !window.confirm('CNPJ ausente ou diferente. Vincular este edital a ' + customer?.legalName + ' mesmo assim?')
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
  const fail = bind.error || link.error || detail.error || list.error;
  return (
    <>
      <Heading title="Clientes">
        {id || creating ? (
          <Button variant="secondary" onClick={() => go(notice ? { edital: String(notice) } : {})}>
            Voltar à lista
          </Button>
        ) : (
          <Button onClick={() => go({ novo: '1' })}>Novo cliente</Button>
        )}
      </Heading>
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
                    {link.data.customer.legalName}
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
              <CustomerPicker account={account} id={picked} onChange={pick} label="Cliente para vínculo manual" />
              <div className={row}>
                <Button variant="primary" disabled={!picked || bind.isPending} onClick={() => bind.mutate(picked)}>
                  Confirmar vínculo
                </Button>
                <Link className="ui-button inline-flex items-center border" data-button-variant="secondary" to={'/editais/' + notice}>
                  Voltar ao edital
                </Link>
              </div>
            </>
          )}
        </section>
      )}
      {creating ? (
        (!notice || link.data) && (
          <CustomerForm key={'new' + notice} account={account} bid={link.data?.notice} saved={saved} />
        )
      ) : id ? (
        detail.data ? (
          <>
            <CustomerForm
              key={id + ':' + detail.data.revision}
              account={account}
              customer={detail.data}
              saved={saved}
            />
            <QuoteList key={'quotes-' + id} account={account} customerId={id} />
            <HistoryPanel key={id} account={account} customer={detail.data} />
          </>
        ) : (
          detail.isLoading && <p>Carregando ficha…</p>
        )
      ) : (
        <section className={card}>
          <Search state={filters} label="Buscar cliente" placeholder="Nome, CNPJ ou município" archive />
          {list.isLoading && <p>Carregando clientes…</p>}
          {list.data?.length === 0 && <p>Nenhum cliente encontrado.</p>}
          {list.data?.slice(0, 20).map((item) => (
            <Link
              key={item.id}
              to={'/clientes?id=' + item.id}
              {...linkRowProps}
              className={
                'grid gap-1 break-words border-t border-slate-200 py-3 dark:border-slate-700 md:grid-cols-[2fr_1fr_1fr] ' +
                focusRow
              }
            >
              <strong>{item.legalName}</strong>
              <span>{formatCnpj(item.cnpj)}</span>
              <span>{[item.city, item.state].filter(Boolean).join(' / ')}</span>
            </Link>
          ))}
          <Pager state={filters} more={(list.data?.length ?? 0) > 20} />
        </section>
      )}
    </>
  );
}

function CustomerForm({
  account,
  customer,
  bid,
  saved,
}: {
  account: number;
  customer?: Customer;
  bid?: Bid;
  saved: (customer: Customer) => void;
}) {
  const [original] = useState<CustomerInput>(() => {
    if (!customer) return initial(bid);
    const { id, ...data } = customer;
    return data;
  });
  const [form, set] = useState(original);
  const [sector, setSector] = useState('');
  const { profile } = form;
  const update = (changes: Partial<CustomerInput['profile']>) =>
    set((prev) => ({ ...prev, profile: { ...prev.profile, ...changes } }));
  const save = useMutation({
    mutationFn: (data: CustomerInput) => saveCustomer(data, customer?.id),
    onSuccess: saved,
  });
  const lookup = useMutation({
    mutationFn: lookupCustomer,
    onSuccess: (result, requested) => {
      const extras = Object.fromEntries(Object.entries(result).filter(([key, value]) => key in fields && value));
      set((old) =>
        old.cnpj.replace(/\D/g, '') !== requested
          ? old
          : { ...old, legalName: result.legalName || old.legalName, profile: { ...old.profile, ...extras } },
      );
    },
  });
  const disabled = lookup.isPending || save.isPending;
  const digits = form.cnpj.replace(/\D/g, '');
  return (
    <form
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) save.mutate(form);
      }}
    >
      <div className={row}>
        <h2 className="min-w-0 flex-1 basis-80 break-words text-lg font-semibold">
          {customer ? customer.legalName : 'Cadastro de cliente'}
        </h2>
        {customer &&
          !customer.archived &&
          (form === original && !sector.trim() && !disabled ? (
            <Link className={primary} to={'/orcamentos?novo=1&cliente=' + customer.id}>
              Novo orçamento
            </Link>
          ) : (
            <small>Salve a ficha antes de iniciar um orçamento.</small>
          ))}
        {customer && (
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={() => {
              if (customer.archived || window.confirm('Arquivar este cliente e preservar seu histórico?'))
                save.mutate({ ...form, archived: !form.archived });
            }}
          >
            {customer.archived ? 'Reativar' : 'Arquivar'}
          </Button>
        )}
      </div>
      <fieldset className="min-w-0 space-y-4" disabled={disabled || form.archived}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0">
            CNPJ
            <input
              className={customerControl}
              required
              readOnly={!!customer}
              maxLength={18}
              value={form.cnpj}
              onChange={(event) => set({ ...form, cnpj: event.target.value })}
            />
          </label>
          <Button
            type="button"
            variant="secondary"
            disabled={digits.length !== 14}
            onClick={() => {
              if (
                !form.legalName ||
                window.confirm('Atualizar os dados da ficha com o cadastro público? Confira os dados antes de salvar.')
              )
                lookup.mutate(digits);
            }}
          >
            {lookup.isPending ? 'Consultando…' : 'Consultar CNPJ'}
          </Button>
        </div>
        {lookup.error && (
          <p role="alert" className={errorText}>
            {lookup.error.message}
          </p>
        )}
        <div className={grid}>
          <label className="sm:col-span-2">
            Razão social
            <input
              className={customerControl}
              required
              maxLength={200}
              value={form.legalName}
              onChange={(event) => set({ ...form, legalName: event.target.value })}
            />
          </label>
          <label>
            Tipo de entidade
            <select
              className={customerControl}
              value={profile.entityType}
              onChange={(event) => update({ entityType: event.target.value })}
            >
              {[
                'Prefeitura',
                'Câmara',
                'Fundação',
                'Autarquia',
                'Fundo',
                'Consórcio',
                'Governo estadual',
                'Órgão federal',
                'Empresa',
                'Outra',
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {Object.entries(fields).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                className={customerControl}
                maxLength={key === 'state' ? 2 : 200}
                value={profile[key as keyof typeof fields]}
                onChange={(event) => update({ [key]: event.target.value })}
              />
            </label>
          ))}
        </div>
        <fieldset className={grid}>
          <legend className="mb-2 font-semibold">População do município</legend>
          <label>
            Habitantes
            <input
              className={customerControl}
              type="number"
              min={0}
              max={2147483647}
              step={1}
              placeholder="Não informada"
              value={profile.population ?? ''}
              onChange={(event) =>
                update({ population: event.target.value === '' ? undefined : event.target.valueAsNumber })
              }
            />
          </label>
          <label>
            Ano de referência
            <input
              className={customerControl}
              type="number"
              min={1000}
              max={9999}
              step={1}
              value={profile.populationYear ?? ''}
              onChange={(event) =>
                update({ populationYear: event.target.value === '' ? undefined : event.target.valueAsNumber })
              }
            />
          </label>
          <label>
            Fonte
            <input
              className={customerControl}
              maxLength={200}
              value={profile.populationSource ?? ''}
              onChange={(event) => update({ populationSource: event.target.value || undefined })}
            />
          </label>
        </fieldset>
        <CustomerPicker
          account={account}
          exclude={customer?.id}
          label="Entidade principal (opcional)"
          id={form.parentId ?? undefined}
          onChange={(id) => set({ ...form, parentId: id || null })}
        />
        <h3 className="font-semibold">Setores e contatos</h3>
        <div className={row}>
          <input
            className={customerControl + ' max-w-sm'}
            aria-label="Novo setor"
            placeholder="Nome do setor"
            maxLength={200}
            value={sector}
            onChange={(event) => setSector(event.target.value)}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!sector.trim() || profile.departments.includes(sector.trim())}
            onClick={() => {
              update({ departments: [...profile.departments, sector.trim()] });
              setSector('');
            }}
          >
            Adicionar setor
          </Button>
        </div>
        <div className={row}>
          {profile.departments.map((name) => (
            <Button
              type="button"
              variant="secondary"
              key={name}
              title="Remover setor sem contatos"
              disabled={profile.contacts.some((c) => c.department === name)}
              onClick={() => update({ departments: profile.departments.filter((x) => x !== name) })}
            >
              {name} ×
            </Button>
          ))}
        </div>
        {profile.contacts.map((contact) => {
          const change = (patch: Partial<typeof contact>) =>
            update({
              contacts: profile.contacts.map((item) => (item.id === contact.id ? { ...item, ...patch } : item)),
            });
          return (
            <div className={grid + ' items-end rounded-xl border border-slate-200 p-3 dark:border-slate-600'} key={contact.id}>
              {Object.entries(personal).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    className={customerControl}
                    required={key === 'name'}
                    maxLength={200}
                    value={contact[key as keyof typeof personal]}
                    onChange={(event) => change({ [key]: event.target.value })}
                  />
                </label>
              ))}
              <label>
                Setor
                <select
                  className={customerControl}
                  value={contact.department}
                  onChange={(event) => change({ department: event.target.value })}
                >
                  <option value="">Sem setor</option>
                  {profile.departments.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                variant="secondary"
                className="justify-self-start"
                onClick={() => update({ contacts: profile.contacts.filter((item) => item.id !== contact.id) })}
              >
                Remover contato
              </Button>
            </div>
          );
        })}
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            update({
              contacts: [
                ...profile.contacts,
                { id: crypto.randomUUID(), name: '', phone: '', email: '', role: '', department: '' },
              ],
            })
          }
        >
          Adicionar contato
        </Button>
      </fieldset>
      {save.error && (
        <p role="alert" className={errorText}>
          {save.error.message}
        </p>
      )}
      {!form.archived && (
        <Button type="submit" disabled={disabled || !!sector.trim()}>
          {bid ? 'Salvar e vincular ao edital' : 'Salvar cliente'}
        </Button>
      )}
      {sector.trim() && <small> Adicione o setor ou limpe o campo antes de salvar.</small>}
    </form>
  );
}

function HistoryPanel({ account, customer }: { account: number; customer: Customer }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const [bid, setBid] = useState('');
  const keys = customerKeys(account);
  const history = useQuery({
    queryKey: [...keys, 'history', customer.id, page],
    queryFn: ({ signal }) => historyFor(customer.id, page, signal),
  });
  const options = useQuery({
    queryKey: ['documentNotices', account],
    queryFn: ({ signal }) => fetchProposalNotices(signal),
  });
  const client = useQueryClient();
  const link = useMutation({
    mutationFn: async () => {
      const data = await getAssociation(Number(bid));
      if (
        (data.notice.cnpj !== customer.cnpj || (data.customer && data.customer.id !== customer.id)) &&
        !window.confirm('O CNPJ ou vínculo atual difere da ficha. Confirmar a associação a ' + customer.legalName + '?')
      )
        return;
      await associate(Number(bid), customer.id, true);
      setBid('');
      setPage(0);
      await client.invalidateQueries({ queryKey: keys });
    },
  });
  const problem = link.error || history.error || options.error;
  return (
    <section className={card}>
      <div className={row}>
        <h2 className="font-semibold">Editais e documentos</h2>
        {!customer.archived && (
          <Link className={primary} to={'/documentos?novo=1&cliente=' + customer.id}>
            Criar documento
          </Link>
        )}
      </div>
      {!customer.archived && (
        <div className={row}>
          <select
            aria-label="Edital para vincular"
            className={customerControl + ' max-w-lg'}
            value={bid}
            onChange={(event) => setBid(event.target.value)}
          >
            <option value="">Escolher em Meus editais</option>
            {options.data?.map((o) => (
              <option key={o.id} value={o.id}>
                {o.number} · {o.agency}
              </option>
            ))}
          </select>
          <Button variant="secondary" disabled={!bid || link.isPending} onClick={() => link.mutate()}>
            Vincular edital
          </Button>
          <Link className="underline" to="/buscar">
            Pesquisar no catálogo
          </Link>
        </div>
      )}
      {problem && (
        <p role="alert" className={errorText}>
          {problem.message}
        </p>
      )}
      {history.data && (
        <>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <h3 className="mb-2 font-medium">Editais por CNPJ ou vínculo manual</h3>
              {history.data.bids.slice(0, 20).map((x) => (
                <div key={x.id} {...actionableRow('Abrir edital ' + bidLabel(x), () => navigate('/editais/' + x.id))}>
                  <Link className="underline" to={'/editais/' + x.id}>
                    {bidLabel(x)}
                  </Link>
                  <Link className="text-sm underline" to={'/clientes?edital=' + x.id}>
                    Vínculo
                  </Link>
                  {!customer.archived && (
                    <Link
                      className="text-sm underline"
                      to={'/documentos?novo=1&cliente=' + customer.id + '&edital=' + x.id}
                    >
                      Novo documento
                    </Link>
                  )}
                </div>
              ))}
              {!history.data.bids.length && <p>Nenhum edital nesta página.</p>}
            </div>
            <div>
              <h3 className="mb-2 font-medium">Documentos do cliente</h3>
              {history.data.documents.slice(0, 20).map((item) =>
                item.issued ? (
                  <div className="border-b py-2" key={item.id}>
                    {item.title} · Emitido
                  </div>
                ) : (
                  <Link
                    key={item.id}
                    {...linkRowProps}
                    className={'block border-b py-2 underline ' + focusRow}
                    to={'/documentos?editar=' + item.id}
                  >
                    {item.title} · Rascunho
                  </Link>
                ),
              )}
              {!history.data.documents.length && <p>Nenhum documento nesta página.</p>}
            </div>
          </div>
          <Pager
            state={{ page, setPage }}
            more={Math.max(history.data.bids.length, history.data.documents.length) > 20}
          />
        </>
      )}
    </section>
  );
}
