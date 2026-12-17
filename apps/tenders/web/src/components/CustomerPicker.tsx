import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { formatCnpj } from '@ui/utils/brazilDocuments';
import { customerLabel, customerKeys, findCustomers, getCustomer } from '../services/customers';
export const customerControl =
  'ui-field tenders-commercial-field block min-w-0 w-full max-w-full border bg-white px-3 py-1.5 text-slate-900 dark:bg-slate-900 dark:text-white dark:[color-scheme:dark]';
export function CustomerPicker({
  account,
  id,
  parentId,
  onChange,
  label = 'Cliente',
  disabled = false,
}: {
  account: number;
  id?: string;
  parentId?: string;
  onChange: (id: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [term, setTerm] = useState('');
  const options = useQuery({
    queryKey: [...customerKeys(account), 'options', term, parentId],
    queryFn: ({ signal }) => findCustomers(term, 0, false, signal, parentId),
    enabled: !disabled && !id && (open || !!parentId),
  });
  const selected = useQuery({
    queryKey: [...customerKeys(account), 'detail', id],
    queryFn: ({ signal }) => getCustomer(id!, signal),
    enabled: !!id,
  });
  const rows = options.data ?? [];
  const index = active < rows.length ? active : 0;
  const current = rows[index];
  function choose(next: string) {
    setOpen(false);
    setActive(0);
    setTerm('');
    onChange(next);
  }
  if (parentId && !open && !term && !id && !options.error && !rows.length) return null;
  return (
    <div className="grid min-w-0 gap-1">
      <span className="text-sm font-medium">{label}</span>
      {id ? (
        <div className="flex min-w-0 items-center gap-2">
          <strong className="min-w-0 flex-1 break-words">
            {selected.data ? customerLabel(selected.data) : selected.isLoading ? 'Carregando cliente…' : ''}
          </strong>
          {!disabled && (
            <button
              type="button"
              title={'Limpar ' + label}
              aria-label={'Limpar ' + label}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border"
              onClick={() => choose('')}
            >
              <X aria-hidden size={18} />
            </button>
          )}
        </div>
      ) : (
        <>
          <input
            type="search"
            className={customerControl}
            disabled={disabled}
            aria-label={'Pesquisar ' + label}
            placeholder="Nome, município ou CNPJ"
            role="combobox"
            autoComplete="off"
            maxLength={120}
            value={term}
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open && current ? listId + '-' + current.id : undefined}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onChange={(event) => {
              setTerm(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && open) {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (open && current) choose(current.id);
                else setOpen(true);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setOpen(true);
                if (!open || !rows.length) return;
                const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
                setActive(next);
                document.getElementById(listId + '-' + rows[next]!.id)?.scrollIntoView({ block: 'nearest' });
              }
            }}
          />
          {open && (
            <ul
              role="listbox"
              aria-label={label}
              id={listId}
              className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800"
            >
              {rows.map((entry, i) => (
                <li
                  key={entry.id}
                  role="option"
                  aria-selected={index === i}
                  id={listId + '-' + entry.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(entry.id)}
                  className={
                    'grid min-h-11 cursor-pointer content-center gap-0.5 break-words px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-700 ' +
                    (index === i ? 'bg-brand-50 text-brand-800 dark:bg-slate-700 dark:text-white' : '')
                  }
                >
                  {customerLabel(entry)}
                  {entry.cnpj && <span className="text-xs">{formatCnpj(entry.cnpj)}</span>}
                </li>
              ))}
              {!rows.length && !options.error && (
                <li role="presentation" className="p-3">
                  {options.isLoading ? 'Buscando…' : 'Nenhum cliente encontrado.'}
                </li>
              )}
            </ul>
          )}
          {open && rows.length > 20 && <small>Refine a busca para localizar outros clientes.</small>}
        </>
      )}
      {(options.error || selected.error) && <span role="alert">Não foi possível consultar clientes.</span>}
    </div>
  );
}
