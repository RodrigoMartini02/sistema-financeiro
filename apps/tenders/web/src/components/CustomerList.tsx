import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { Button } from '@ui/components/button';
import { formatCnpj } from '@ui/utils/brazilDocuments';
import {
  customerKeys,
  customerLabel,
  findCustomerMunicipalities,
  findCustomers,
} from '../services/customers';
import { card, control, Feedback, muted, Pager, Search, useSearch } from './commercial/Kit';
import { focusRow, rowActionProps } from './listActions';

type Position = { view: string; scroll: number; focus: string };
type Props = { account: number; open: (params: Record<string, string>) => void };

export function CustomerList({ account, open }: Props) {
  const filters = useSearch(account + ':customers');
  const { q, page, archived, status: municipality } = filters;
  const keys = customerKeys(account);
  const client = useQueryClient();
  const memory = ['customer-position', account];
  const view = JSON.stringify([q, page, archived, municipality]);
  const [saved, setSaved] = useState(() => client.getQueryData<Position>(memory));
  const locations = useQuery({
    queryKey: [...keys, 'municipalities'],
    queryFn: ({ signal }) => findCustomerMunicipalities(signal),
  });
  const list = useQuery({
    queryKey: [...keys, 'list', q, page, archived, municipality],
    queryFn: ({ signal }) => findCustomers(q, page, archived, signal, undefined, municipality),
  });

  useEffect(() => {
    if (!saved || saved.view !== view || !list.data) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, saved.scroll);
      document.getElementById(saved.focus)?.focus({ preventScroll: true });
      setSaved(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [list.data, saved, view]);

  function visit(id: string, clone = false) {
    const focus = (clone ? 'clone-' : 'customer-') + id;
    client.setQueryData<Position>(memory, { view, scroll: window.scrollY, focus });
    open(clone ? { clonar: id } : { id });
  }
  return (
    <section className={card}>
      <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(14rem,1fr)]">
        <Search state={filters} label="Buscar cliente" placeholder="Nome ou CNPJ" archive />
        <select
          className={control}
          aria-label="Filtrar por município"
          value={municipality}
          onChange={(e) => filters.setStatus(e.target.value)}
        >
          <option value="">Todos os municípios</option>
          {municipality && !locations.data?.includes(municipality) && <option>{municipality}</option>}
          {locations.data?.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      <Feedback
        pending={list.isLoading}
        error={list.error ?? locations.error}
        empty={list.data && !list.data.length ? 'Nenhum cliente encontrado.' : undefined}
      />
      {!!list.data?.length && (
        <table aria-label="Clientes" className="w-full table-fixed text-left text-sm">
          <thead className="text-xs text-slate-600 dark:text-slate-300">
            <tr>
              <th scope="col" className="px-2 py-2">
                Cliente
              </th>
              <th scope="col" className="hidden w-[23%] px-2 md:table-cell">
                Município
              </th>
              <th scope="col" className="hidden w-[16%] px-2 md:table-cell">
                Tipo
              </th>
              <th scope="col" className="hidden w-44 px-2 md:table-cell">
                CNPJ
              </th>
              <th scope="col" className="w-16 text-center">
                Clonar
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data.slice(0, 20).map((item) => {
              const location = [item.city, item.state].filter(Boolean).join('/');
              const number = item.cnpj && formatCnpj(item.cnpj);
              return (
                <tr
                  key={item.id}
                  id={'customer-' + item.id}
                  className={'border-t border-slate-200 dark:border-slate-700 ' + focusRow}
                  {...rowActionProps<HTMLTableRowElement>('Abrir ' + customerLabel(item), () =>
                    visit(item.id),
                  )}
                >
                  <td className="break-words px-2 py-3 font-medium">
                    {item.displayName}
                    <span className={'mt-1 block font-normal md:hidden ' + muted}>
                      {[location, item.entityType, number].filter(Boolean).join(' · ')}
                    </span>
                  </td>
                  <td className="hidden break-words px-2 md:table-cell">{location || '—'}</td>
                  <td className="hidden break-words px-2 md:table-cell">{item.entityType}</td>
                  <td className="hidden px-2 tabular-nums md:table-cell">{number || '—'}</td>
                  <td className="py-1.5 text-center">
                    <Button
                      id={'clone-' + item.id}
                      variant="secondary"
                      size="icon"
                      type="button"
                      title="Clonar cadastro"
                      aria-label={'Clonar cadastro de ' + customerLabel(item)}
                      onClick={() => visit(item.id, true)}
                    >
                      <Copy size={17} aria-hidden />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <Pager state={filters} more={(list.data?.length ?? 0) > 20} />
    </section>
  );
}
