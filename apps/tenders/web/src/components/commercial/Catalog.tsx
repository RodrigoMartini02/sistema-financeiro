import { useQuery } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { X } from 'lucide-react';
import { customerControl } from '../CustomerPicker';
import {
  catalogPage,
  catalogSelection,
  commercialKey,
  type Catalog,
  type Resource,
  type ProductProfile,
} from '../../services/commercial';
import { Feedback, Pager, row, Search, useSearch } from './Kit';

export const billingNames: Record<ProductProfile['billing'], string> = {
  monthly: 'Mensalidade',
  once: 'Serviço único',
  hour: 'Hora técnica',
  production: 'Produção',
};
export const serviceNames: Record<ProductProfile['service'], string> = {
  implementation: 'Implantação',
  conversion: 'Conversão',
  training: 'Treinamento',
  support: 'Apoio',
  other: 'Outros serviços',
};
export function useSelection<R extends Resource>(account: number, kind: R, ids: string[]) {
  return useQuery({
    queryKey: [...commercialKey(account), kind, 'selection', ids],
    queryFn: ({ signal }) => catalogSelection(kind, ids, signal),
    enabled: ids.length > 0,
  });
}
function useList<R extends Resource>(account: number, kind: R, state: ReturnType<typeof useSearch>) {
  const { q, page, archived } = state;
  return useQuery({
    queryKey: [...commercialKey(account), kind, q, page, archived],
    queryFn: ({ signal }) => catalogPage(kind, q, page, archived, signal),
  });
}

export function Picker<R extends Resource>({
  account,
  kind,
  label,
  ids,
  onChange,
}: {
  account: number;
  kind: R;
  label: string;
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const state = useSearch();
  const list = useList(account, kind, state);
  const selected = useSelection(account, kind, ids);
  const name = (item: Catalog[Resource]) => ('code' in item ? item.code + ' · ' : '') + item.name;
  return (
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-600">
      <legend className="px-2 font-semibold">
        {label} ({ids.length})
      </legend>
      <div className={row}>
        {selected.data?.map((item) => (
          <button
            type="button"
            className="inline-flex min-h-[var(--action-compact)] max-w-full items-center gap-2 rounded-lg bg-cyan-50 px-2 py-1.5 text-left text-sm text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200"
            aria-label={'Remover ' + name(item)}
            key={item.id}
            onClick={() => onChange(ids.filter((id) => id !== item.id))}
          >
            <span className="break-words">
              {name(item)}
              {item.archived ? ' · arquivado' : ''}
            </span>
            <X size={15} className="shrink-0" />
          </button>
        ))}
      </div>
      <Feedback error={selected.error} pending={selected.isLoading} />
      {selected.error && (
        <Button type="button" variant="secondary" onClick={() => onChange([])}>
          Limpar vínculos
        </Button>
      )}
      <Search state={state} label={'Buscar em ' + label.toLowerCase()} />
      <Feedback
        pending={list.isLoading}
        error={list.error}
        empty={list.data?.length === 0 ? 'Nenhum registro ativo.' : undefined}
      />
      <select
        className={customerControl}
        value=""
        aria-label={'Adicionar em ' + label}
        disabled={ids.length >= 100}
        onChange={(e) => {
          if (e.target.value) onChange([...ids, e.target.value]);
        }}
      >
        <option value="">Selecione para adicionar</option>
        {list.data
          ?.slice(0, 20)
          .filter((item) => !ids.includes(item.id))
          .map((item) => (
            <option key={item.id} value={item.id}>
              {name(item)}
            </option>
          ))}
      </select>
      <Pager state={state} more={(list.data?.length ?? 0) > 20} />
    </fieldset>
  );
}
