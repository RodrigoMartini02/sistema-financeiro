import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatCnpj } from '@ui/utils/brazilDocuments';
import { customerKeys, findCustomers, getCustomer } from '../services/customers';
export const customerControl =
  'ui-field tenders-commercial-field block min-w-0 w-full max-w-full border bg-white px-3 py-1.5 text-slate-900 dark:bg-slate-900 dark:text-white dark:[color-scheme:dark]';
export function CustomerPicker({
  account,
  id,
  exclude,
  parentId,
  onChange,
  label = 'Cliente',
  disabled = false,
}: {
  account: number;
  id?: string;
  exclude?: string;
  parentId?: string;
  onChange: (id: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const [term, setTerm] = useState('');
  const options = useQuery({
    queryKey: [...customerKeys(account), 'options', term, parentId],
    queryFn: ({ signal }) => findCustomers(term, 0, false, signal, parentId),
    enabled: !disabled,
  });
  const selected = useQuery({
    queryKey: [...customerKeys(account), 'detail', id],
    queryFn: ({ signal }) => getCustomer(id!, signal),
    enabled: !!id,
  });
  const rows = options.data?.filter((r) => r.id !== exclude) ?? [];
  if (parentId && !term && !id && options.data?.length === 0) return null;
  return (
    <div className="grid min-w-0 gap-1">
      {!disabled && (!parentId || term || rows.length > 20) && (
        <input
          className={customerControl}
          type="search"
          maxLength={120}
          aria-label={'Pesquisar ' + label}
          placeholder="Buscar por nome ou CNPJ"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
      )}
      <label className="min-w-0">
        {label}
        <select
          className={customerControl}
          disabled={disabled}
          value={id ?? ''}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Selecionar {label.toLowerCase()}</option>
          {id && !rows.some((r) => r.id === id) && (
            <option value={id}>{selected.data?.legalName ?? 'Carregando cliente…'}</option>
          )}
          {rows.slice(0, 21).map((row) => (
            <option key={row.id} value={row.id}>
              {row.legalName} · {formatCnpj(row.cnpj)}
            </option>
          ))}
        </select>
      </label>
      {rows.length > 20 && <small>Refine a busca para localizar outros clientes.</small>}
      {(options.error || selected.error) && <span role="alert">Não foi possível consultar clientes.</span>}
    </div>
  );
}
